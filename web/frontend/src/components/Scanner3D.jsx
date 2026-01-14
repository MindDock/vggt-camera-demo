import React, { useRef, useState, useEffect } from 'react';
import { Camera, Trash2, Box, RotateCcw, Cloud, Cpu, RefreshCw } from 'lucide-react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, Grid } from '@react-three/drei';

const Scanner3D = () => {
    const videoRef = useRef(null);
    const [stream, setStream] = useState(null);
    const [frames, setFrames] = useState([]);
    const [isProcessing, setIsProcessing] = useState(false);
    const [pointCloudData, setPointCloudData] = useState(null);
    const [useCloudMode, setUseCloudMode] = useState(false);
    const [processingStatus, setProcessingStatus] = useState('');
    const [cameras, setCameras] = useState([]);
    const [selectedCamera, setSelectedCamera] = useState('');

    useEffect(() => {
        initCameras();

        // 监听设备变化 (如 iPhone 连接/断开)
        navigator.mediaDevices.addEventListener('devicechange', refreshCameraList);

        return () => {
            stopCamera();
            navigator.mediaDevices.removeEventListener('devicechange', refreshCameraList);
        };
    }, []);

    // 枚举所有可用摄像头
    const initCameras = async () => {
        try {
            // 先请求权限，这样才能获取完整的设备列表
            await navigator.mediaDevices.getUserMedia({ video: true });
            await refreshCameraList();
        } catch (e) {
            console.error("Camera permission error", e);
        }
    };

    const refreshCameraList = async () => {
        try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const videoDevices = devices.filter(d => d.kind === 'videoinput');
            console.log('Available cameras:', videoDevices);
            setCameras(videoDevices);

            // 如果还没选择摄像头，自动选择第一个
            if (videoDevices.length > 0 && !selectedCamera) {
                const defaultCamera = videoDevices[0].deviceId;
                setSelectedCamera(defaultCamera);
                startCameraWithDevice(defaultCamera);
            }
        } catch (e) {
            console.error("Failed to enumerate devices", e);
        }
    };

    const startCameraWithDevice = async (deviceId) => {
        // 先停止现有流
        if (stream) {
            stream.getTracks().forEach(t => t.stop());
        }

        try {
            const constraints = {
                video: {
                    deviceId: deviceId ? { exact: deviceId } : undefined,
                    width: { ideal: 1280 },
                    height: { ideal: 720 }
                }
            };
            const s = await navigator.mediaDevices.getUserMedia(constraints);
            setStream(s);
            if (videoRef.current) {
                videoRef.current.srcObject = s;
            }
        } catch (e) {
            console.error("Camera error", e);
        }
    };

    const handleCameraChange = (e) => {
        const deviceId = e.target.value;
        setSelectedCamera(deviceId);
        startCameraWithDevice(deviceId);
    };

    const stopCamera = () => {
        if (stream) {
            stream.getTracks().forEach(t => t.stop());
        }
    };

    const captureFrame = () => {
        if (!videoRef.current) return;
        const canvas = document.createElement('canvas');
        canvas.width = videoRef.current.videoWidth;
        canvas.height = videoRef.current.videoHeight;
        canvas.getContext('2d').drawImage(videoRef.current, 0, 0);

        canvas.toBlob(blob => {
            const url = URL.createObjectURL(blob);
            setFrames(prev => [...prev, { blob, url, id: Date.now() }]);
        }, 'image/jpeg');
    };

    const clearFrames = () => {
        setFrames([]);
        setPointCloudData(null);
    };

    const generate3D = async () => {
        if (frames.length < 2) return;
        setIsProcessing(true);
        setProcessingStatus(useCloudMode ? 'Connecting to HuggingFace...' : 'Processing locally...');

        const formData = new FormData();
        frames.forEach((f, i) => {
            formData.append('files', f.blob, `frame_${i}.jpg`);
        });

        const endpoint = useCloudMode
            ? 'http://localhost:8000/api/capture-cloud'
            : 'http://localhost:8000/api/capture';

        try {
            if (useCloudMode) {
                setProcessingStatus('Uploading to HuggingFace VGGT Space...');
            }

            const response = await fetch(endpoint, {
                method: 'POST',
                body: formData
            });
            const data = await response.json();
            console.log("3D Response:", data);

            if (data.status === 'success' && data.points) {
                // Local mode returns points directly
                const positions = new Float32Array(data.points);
                const colors = new Float32Array(data.colors.map(c => c / 255.0));

                setPointCloudData({
                    positions,
                    colors,
                    count: data.pointCount
                });
                setProcessingStatus(`Generated ${data.pointCount} points`);
                console.log(`Loaded ${data.pointCount} points with colors`);
            } else if (data.source === 'huggingface') {
                // Cloud mode response
                setProcessingStatus('Cloud processing complete! Check console for details.');
                console.log('HuggingFace response:', data);
                // TODO: Parse cloud response for visualization
            } else if (data.error) {
                setProcessingStatus(`Error: ${data.error}`);
                console.error("3D generation error:", data.error);
            }
        } catch (e) {
            setProcessingStatus(`Error: ${e.message}`);
            console.error("Upload error", e);
        } finally {
            setIsProcessing(false);
        }
    };

    return (
        <>
            <div className="page-header">
                <h1 className="page-title">3D Scanner</h1>
                <div className="header-actions">
                    {/* Mode Toggle */}
                    <button
                        onClick={() => setUseCloudMode(!useCloudMode)}
                        className={`btn ${useCloudMode ? 'btn-primary' : 'btn-secondary'}`}
                        title={useCloudMode ? 'Using HuggingFace API (Best Quality)' : 'Using Local Model (Fast)'}
                    >
                        {useCloudMode ? <Cloud size={16} /> : <Cpu size={16} />}
                        {useCloudMode ? 'Cloud' : 'Local'}
                    </button>

                    <button onClick={clearFrames} className="btn btn-secondary" disabled={frames.length === 0}>
                        <RotateCcw /> Reset
                    </button>
                    <button
                        onClick={generate3D}
                        disabled={frames.length < 2 || isProcessing}
                        className="btn btn-primary"
                    >
                        <Box />
                        {isProcessing ? processingStatus || 'Processing...' : 'Generate 3D'}
                    </button>
                </div>
            </div>

            {/* Status Bar */}
            {processingStatus && (
                <div className={`status-bar ${processingStatus.includes('Error') ? 'status-error' : 'status-info'}`}>
                    {useCloudMode && <Cloud size={14} />}
                    {processingStatus}
                </div>
            )}

            <div className="scanner-layout">
                {/* Left Column: Camera + Thumbnails */}
                <div className="scanner-sidebar">
                    {/* Camera View */}
                    <div className="capture-preview">
                        {/* Camera Selector */}
                        <div className="camera-selector">
                            <select
                                value={selectedCamera}
                                onChange={handleCameraChange}
                                className="camera-dropdown"
                            >
                                {cameras.map((cam, idx) => (
                                    <option key={cam.deviceId} value={cam.deviceId}>
                                        {cam.label || `Camera ${idx + 1}`}
                                    </option>
                                ))}
                            </select>
                            <button
                                onClick={refreshCameraList}
                                className="camera-refresh-btn"
                                title="Refresh camera list"
                            >
                                <RefreshCw size={14} />
                            </button>
                        </div>
                        <video ref={videoRef} autoPlay muted playsInline />
                        <span className="frame-counter">Frames: {frames.length}</span>
                        <div className="capture-overlay">
                            <button onClick={captureFrame} className="capture-button">
                                <Camera />
                            </button>
                        </div>
                        <span className="capture-hint">Hover to capture</span>
                    </div>

                    {/* Thumbnails */}
                    <div className="thumbnails-panel">
                        <h3 className="thumbnails-title">Captured Frames</h3>
                        <div className="thumbnails-grid">
                            {frames.map((frame, idx) => (
                                <div key={frame.id} className="thumbnail">
                                    <img src={frame.url} alt={`Frame ${idx + 1}`} />
                                    <div className="thumbnail-overlay">
                                        <button
                                            onClick={() => setFrames(frames.filter(f => f.id !== frame.id))}
                                            className="thumbnail-delete"
                                        >
                                            <Trash2 />
                                        </button>
                                    </div>
                                    <span className="thumbnail-number">#{idx + 1}</span>
                                </div>
                            ))}
                            {frames.length === 0 && (
                                <div className="thumbnails-empty">
                                    No frames captured yet.
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Right Column: 3D Visualization */}
                <div className="viewer-3d">
                    {!pointCloudData ? (
                        <div className="viewer-placeholder">
                            <Box />
                            <p>Capture frames and click Generate to view 3D model</p>
                        </div>
                    ) : (
                        <Canvas camera={{ position: [2, 2, 2], fov: 60 }}>
                            <color attach="background" args={['#050508']} />
                            <ambientLight intensity={0.5} />
                            <pointLight position={[10, 10, 10]} />
                            <OrbitControls makeDefault />
                            <Grid args={[10, 10]} cellColor="#333" sectionColor="#555" fadeDistance={20} />

                            {/* Point Cloud with vertex colors */}
                            <points>
                                <bufferGeometry>
                                    <bufferAttribute
                                        attach="attributes-position"
                                        count={pointCloudData.count}
                                        array={pointCloudData.positions}
                                        itemSize={3}
                                    />
                                    <bufferAttribute
                                        attach="attributes-color"
                                        count={pointCloudData.count}
                                        array={pointCloudData.colors}
                                        itemSize={3}
                                    />
                                </bufferGeometry>
                                <pointsMaterial size={0.02} vertexColors sizeAttenuation />
                            </points>
                        </Canvas>
                    )}
                </div>
            </div>
        </>
    );
};

export default Scanner3D;
