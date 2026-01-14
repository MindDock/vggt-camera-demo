import React, { useEffect, useRef, useState } from 'react';
import { Camera, AlertCircle, Play, Pause, RefreshCw } from 'lucide-react';

const DepthStream = () => {
    const videoRef = useRef(null);
    const canvasRef = useRef(null);
    const depthImageRef = useRef(null);
    const wsRef = useRef(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [error, setError] = useState(null);
    const [fps, setFps] = useState(0);
    const frameCountRef = useRef(0);
    const lastTimeRef = useRef(Date.now());
    const isWaitingRef = useRef(false);

    // Camera device selection
    const [devices, setDevices] = useState([]);
    const [selectedDeviceId, setSelectedDeviceId] = useState('');

    // Load available cameras on mount
    useEffect(() => {
        loadCameraDevices();
    }, []);

    const loadCameraDevices = async () => {
        try {
            // Need to request permission first to get device labels
            await navigator.mediaDevices.getUserMedia({ video: true })
                .then(stream => stream.getTracks().forEach(t => t.stop()));

            const deviceList = await navigator.mediaDevices.enumerateDevices();
            const videoDevices = deviceList.filter(d => d.kind === 'videoinput');
            setDevices(videoDevices);

            // Default to first device if none selected
            if (videoDevices.length > 0 && !selectedDeviceId) {
                setSelectedDeviceId(videoDevices[0].deviceId);
            }
        } catch (err) {
            console.error("Error loading cameras:", err);
        }
    };

    // FPS Counter
    useEffect(() => {
        const interval = setInterval(() => {
            const now = Date.now();
            const delta = (now - lastTimeRef.current) / 1000;
            if (delta > 0) {
                setFps(Math.round(frameCountRef.current / delta));
            }
            frameCountRef.current = 0;
            lastTimeRef.current = now;
        }, 1000);
        return () => clearInterval(interval);
    }, []);

    const startStream = async () => {
        setError(null);
        try {
            const constraints = selectedDeviceId
                ? { video: { deviceId: { exact: selectedDeviceId } } }
                : { video: true };

            const stream = await navigator.mediaDevices.getUserMedia(constraints);
            if (videoRef.current) {
                videoRef.current.srcObject = stream;
                videoRef.current.onloadedmetadata = () => {
                    videoRef.current.play();
                    setIsPlaying(true);
                    connectWebSocket();
                };
            }
        } catch (err) {
            setError("Failed to access camera: " + err.message);
        }
    };

    const stopStream = () => {
        if (videoRef.current && videoRef.current.srcObject) {
            videoRef.current.srcObject.getTracks().forEach(track => track.stop());
            videoRef.current.srcObject = null;
        }
        if (wsRef.current) {
            wsRef.current.close();
            wsRef.current = null;
        }
        setIsPlaying(false);
        isWaitingRef.current = false;
    };

    // Restart stream when camera changes
    const handleCameraChange = (e) => {
        const newDeviceId = e.target.value;
        setSelectedDeviceId(newDeviceId);
        if (isPlaying) {
            stopStream();
            setTimeout(() => startStream(), 100);
        }
    };

    const connectWebSocket = () => {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        wsRef.current = new WebSocket(`${protocol}//localhost:8000/ws/depth`);

        wsRef.current.onopen = () => {
            console.log("WebSocket Connected");
            isWaitingRef.current = false;
        };

        wsRef.current.onmessage = (event) => {
            isWaitingRef.current = false;
            const blob = event.data;
            const url = URL.createObjectURL(blob);
            if (depthImageRef.current) {
                const oldUrl = depthImageRef.current.src;
                if (oldUrl && oldUrl.startsWith('blob:')) {
                    URL.revokeObjectURL(oldUrl);
                }
                depthImageRef.current.src = url;
                frameCountRef.current++;
            }
        };

        wsRef.current.onerror = (err) => {
            console.error("WebSocket Error:", err);
            setError("WebSocket connection failed. Is the backend running?");
            isWaitingRef.current = false;
        };

        wsRef.current.onclose = () => {
            console.log("WebSocket Disconnected");
            isWaitingRef.current = false;
        };
    };

    // Main Loop
    useEffect(() => {
        let intervalId;
        if (isPlaying) {
            intervalId = setInterval(() => {
                sendFrame();
            }, 50);
        }
        return () => clearInterval(intervalId);
    }, [isPlaying]);

    const sendFrame = () => {
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
        if (!videoRef.current || videoRef.current.readyState < 2) return;
        if (isWaitingRef.current) return;

        const canvas = canvasRef.current;
        const video = videoRef.current;
        const ctx = canvas.getContext('2d');

        canvas.width = 518;
        canvas.height = 392;
        ctx.drawImage(video, 0, 0, 518, 392);

        canvas.toBlob((blob) => {
            if (blob && wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
                isWaitingRef.current = true;
                wsRef.current.send(blob);
            }
        }, 'image/jpeg', 0.7);
    };

    // Cleanup on unmount
    useEffect(() => {
        return () => stopStream();
    }, []);

    return (
        <>
            <div className="page-header">
                <h1 className="page-title">Real-time Depth Estimation</h1>
                <div className="header-actions">
                    {/* Camera Selector */}
                    <div className="camera-select">
                        <select
                            value={selectedDeviceId}
                            onChange={handleCameraChange}
                            disabled={devices.length === 0}
                        >
                            {devices.length === 0 ? (
                                <option>No cameras found</option>
                            ) : (
                                devices.map(device => (
                                    <option key={device.deviceId} value={device.deviceId}>
                                        {device.label || `Camera ${devices.indexOf(device) + 1}`}
                                    </option>
                                ))
                            )}
                        </select>
                        <button
                            onClick={loadCameraDevices}
                            className="btn btn-secondary"
                            title="Refresh camera list"
                        >
                            <RefreshCw size={16} />
                        </button>
                    </div>

                    <span className="fps-counter">FPS: {fps}</span>
                    <button
                        onClick={isPlaying ? stopStream : startStream}
                        className={`btn ${isPlaying ? 'btn-danger' : 'btn-success'}`}
                    >
                        {isPlaying ? <Pause /> : <Play />}
                        {isPlaying ? 'Stop' : 'Start Camera'}
                    </button>
                </div>
            </div>

            {error && (
                <div className="error-alert">
                    <AlertCircle />
                    {error}
                </div>
            )}

            <div className="video-grid">
                {/* Input Video */}
                <div className="video-panel">
                    <video ref={videoRef} muted playsInline />
                    <span className="video-label">RGB Input</span>
                    {!isPlaying && (
                        <div className="video-placeholder">
                            <Camera />
                            <span>Click Start Camera</span>
                        </div>
                    )}
                </div>

                {/* Depth Output */}
                <div className="video-panel">
                    <img ref={depthImageRef} alt="" />
                    <span className="video-label">VGGT Depth</span>
                    {!isPlaying && (
                        <div className="video-placeholder">
                            <Camera />
                            <span>Waiting for stream...</span>
                        </div>
                    )}
                </div>
            </div>

            {/* Hidden Canvas */}
            <canvas ref={canvasRef} className="hidden" />
        </>
    );
};

export default DepthStream;
