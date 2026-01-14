import React, { useRef, useState, useEffect, Suspense, useCallback } from 'react';
import { Play, Pause, Move3D, RefreshCw, Hand, Layers } from 'lucide-react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { Hands } from '@mediapipe/hands';
import { Camera } from '@mediapipe/camera_utils';
import * as THREE from 'three';

// Depth occlusion shader material
const createDepthOcclusionMaterial = (depthTexture) => {
    return new THREE.ShaderMaterial({
        uniforms: {
            depthMap: { value: depthTexture },
            nearClip: { value: 0.1 },
            farClip: { value: 10.0 }
        },
        vertexShader: `
            varying vec2 vUv;
            void main() {
                vUv = uv;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
        `,
        fragmentShader: `
            uniform sampler2D depthMap;
            varying vec2 vUv;
            void main() {
                vec4 depth = texture2D(depthMap, vUv);
                // Depth values: red = close, blue = far
                float d = depth.r;
                gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0);
                gl_FragDepth = d;
            }
        `,
        transparent: true,
        depthWrite: true,
        depthTest: true
    });
};

// GLTF Model with physics-like behavior
const Model = ({ url, position, rotation, scale, velocity, isLifted }) => {
    const gltf = useGLTF(url);
    const ref = useRef();
    const currentPos = useRef(new THREE.Vector3(...position));
    const currentVel = useRef(new THREE.Vector3(...velocity));

    useFrame((state, delta) => {
        if (!ref.current) return;

        // Apply velocity with damping
        currentVel.current.multiplyScalar(0.95);
        currentPos.current.add(currentVel.current.clone().multiplyScalar(delta));

        // Apply external velocity
        currentVel.current.add(new THREE.Vector3(...velocity).multiplyScalar(0.1));

        // Bounds
        currentPos.current.x = Math.max(-2, Math.min(2, currentPos.current.x));
        currentPos.current.y = Math.max(-1.5, Math.min(1.5, currentPos.current.y));
        currentPos.current.z = Math.max(-5, Math.min(-0.5, currentPos.current.z));

        // Lifted animation
        if (isLifted) {
            currentPos.current.y += Math.sin(state.clock.elapsedTime * 3) * 0.005;
        }

        // Floating animation
        const float = Math.sin(state.clock.elapsedTime * 2) * 0.01;

        ref.current.position.set(
            currentPos.current.x,
            currentPos.current.y + float,
            currentPos.current.z
        );
        ref.current.rotation.y = rotation[1];
        ref.current.rotation.x = rotation[0] + (isLifted ? Math.sin(state.clock.elapsedTime * 2) * 0.1 : 0);
    });

    // Sync target position
    useEffect(() => {
        currentPos.current.set(...position);
    }, [position]);

    return (
        <primitive
            ref={ref}
            object={gltf.scene.clone()}
            scale={scale}
        />
    );
};

// Depth occlusion plane
const DepthOcclusionPlane = ({ depthTexture }) => {
    const { viewport } = useThree();

    if (!depthTexture) return null;

    return (
        <mesh position={[0, 0, -2]} renderOrder={-1}>
            <planeGeometry args={[viewport.width * 2, viewport.height * 2]} />
            <shaderMaterial
                uniforms={{ depthMap: { value: depthTexture } }}
                vertexShader={`
                    varying vec2 vUv;
                    void main() {
                        vUv = uv;
                        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                    }
                `}
                fragmentShader={`
                    uniform sampler2D depthMap;
                    varying vec2 vUv;
                    void main() {
                        vec4 depth = texture2D(depthMap, vUv);
                        float d = (depth.r + depth.g + depth.b) / 3.0;
                        // Only show where depth is close (for occlusion)
                        if (d > 0.7) {
                            gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
                        } else {
                            discard;
                        }
                    }
                `}
                transparent={true}
                depthWrite={true}
            />
        </mesh>
    );
};

const ARViewer = () => {
    const videoRef = useRef(null);
    const canvasRef = useRef(null);
    const depthCanvasRef = useRef(null);
    const handsRef = useRef(null);
    const cameraRef = useRef(null);
    const wsRef = useRef(null);

    const [isPlaying, setIsPlaying] = useState(false);
    const [depthEnabled, setDepthEnabled] = useState(false);
    const [modelPosition, setModelPosition] = useState([0, 0, -2]);
    const [modelRotation, setModelRotation] = useState([0, 0, 0]);
    const [modelScale, setModelScale] = useState(0.0075);
    const [modelVelocity, setModelVelocity] = useState([0, 0, 0]);
    const [isLifted, setIsLifted] = useState(false);
    const [gestureStatus, setGestureStatus] = useState('No hands detected');
    const [depthTexture, setDepthTexture] = useState(null);

    const [devices, setDevices] = useState([]);
    const [selectedDeviceId, setSelectedDeviceId] = useState('');

    const prevHandsPos = useRef([null, null]);

    const modelPath = '/resources/d.s.s._harbinger_battle_cruiser/scene.gltf';

    // Improved camera device loading
    useEffect(() => {
        loadCameraDevices();

        // Also listen for device changes
        navigator.mediaDevices.addEventListener('devicechange', loadCameraDevices);
        return () => {
            navigator.mediaDevices.removeEventListener('devicechange', loadCameraDevices);
        };
    }, []);

    const loadCameraDevices = async () => {
        try {
            // First request permission to get full device list with labels
            const tempStream = await navigator.mediaDevices.getUserMedia({
                video: true,
                audio: false
            });
            tempStream.getTracks().forEach(t => t.stop());

            // Small delay to ensure devices are enumerated
            await new Promise(resolve => setTimeout(resolve, 100));

            const deviceList = await navigator.mediaDevices.enumerateDevices();
            const videoDevices = deviceList.filter(d => d.kind === 'videoinput');

            console.log('Available cameras:', videoDevices.map(d => d.label || d.deviceId));
            setDevices(videoDevices);

            // Select first device if none selected
            if (videoDevices.length > 0 && !selectedDeviceId) {
                setSelectedDeviceId(videoDevices[0].deviceId);
            }
        } catch (err) {
            console.error("Error loading cameras:", err);
        }
    };

    // Two-hand gesture detection
    const processHandLandmarks = useCallback((multiHandLandmarks, multiHandedness) => {
        if (!multiHandLandmarks || multiHandLandmarks.length === 0) {
            setGestureStatus('👀 Show your hands!');
            setIsLifted(false);
            return;
        }

        const numHands = multiHandLandmarks.length;

        if (numHands === 2) {
            // TWO HANDS DETECTED
            const hand1 = multiHandLandmarks[0];
            const hand2 = multiHandLandmarks[1];

            const hand1Center = {
                x: (hand1[0].x + hand1[5].x + hand1[17].x) / 3,
                y: (hand1[0].y + hand1[5].y + hand1[17].y) / 3
            };
            const hand2Center = {
                x: (hand2[0].x + hand2[5].x + hand2[17].x) / 3,
                y: (hand2[0].y + hand2[5].y + hand2[17].y) / 3
            };

            // Distance between hands
            const handDist = Math.sqrt(
                Math.pow(hand1Center.x - hand2Center.x, 2) +
                Math.pow(hand1Center.y - hand2Center.y, 2)
            );

            // Calculate angle between hands (for rotation gesture)
            const currentAngle = Math.atan2(
                hand2Center.y - hand1Center.y,
                hand2Center.x - hand1Center.x
            );

            // Check if both hands are cupping (fingers pointing inward)
            const hand1IndexTip = hand1[8];
            const hand2IndexTip = hand2[8];
            const fingersPointingIn = Math.abs(hand1IndexTip.x - hand2IndexTip.x) < 0.3;

            if (handDist < 0.4 && fingersPointingIn) {
                // LIFT GESTURE - hands close together, cupping
                setGestureStatus('🙌 Lifting!');
                setIsLifted(true);

                // Move model between hands (flip X for mirror)
                const midX = ((hand1Center.x + hand2Center.x) / 2 - 0.5) * 3;
                const midY = (0.5 - (hand1Center.y + hand2Center.y) / 2) * 2;
                setModelPosition([midX, midY + 0.3, -2]);
            } else if (handDist > 0.2) {
                // TWO-HAND ROTATION - hands apart, rotating around center
                setGestureStatus('� Rotating with both hands!');
                setIsLifted(false);

                // Keep model in center, just rotate
                setModelPosition([0, 0, -2]);

                // Calculate rotation delta from previous frame
                if (prevHandsPos.current[0] && prevHandsPos.current[1]) {
                    const prevAngle = Math.atan2(
                        prevHandsPos.current[1].y - prevHandsPos.current[0].y,
                        prevHandsPos.current[1].x - prevHandsPos.current[0].x
                    );
                    const angleDelta = currentAngle - prevAngle;

                    // Apply rotation (multiply for sensitivity)
                    setModelRotation(prev => [prev[0], prev[1] - angleDelta * 3, prev[2]]);
                }
            } else {
                setGestureStatus('👐 Two hands detected');
                setIsLifted(false);
            }

            prevHandsPos.current = [hand1Center, hand2Center];

        } else {
            // SINGLE HAND
            const hand = multiHandLandmarks[0];
            setIsLifted(false);

            const wrist = hand[0];
            const indexTip = hand[8];
            const middleTip = hand[12];
            const thumbTip = hand[4];
            const pinkyTip = hand[20];

            const handCenterX = (wrist.x + indexTip.x + pinkyTip.x) / 3;
            const handCenterY = (wrist.y + indexTip.y + pinkyTip.y) / 3;

            // Finger detection
            const indexUp = indexTip.y < hand[6].y;
            const middleUp = middleTip.y < hand[10].y;
            const ringUp = hand[16].y < hand[14].y;
            const pinkyUp = pinkyTip.y < hand[18].y;

            const fingersUp = [indexUp, middleUp, ringUp, pinkyUp].filter(Boolean).length;

            // Closed fist - push motion
            if (fingersUp === 0) {
                setGestureStatus('👊 Fist - Pushing!');

                if (prevHandsPos.current[0]) {
                    const deltaX = (prevHandsPos.current[0].x - handCenterX) * 10;
                    const deltaY = (prevHandsPos.current[0].y - handCenterY) * 10;
                    setModelVelocity([deltaX, -deltaY, 0]);
                }
            }
            // Open palm - grab and move (flip X for mirror)
            else if (fingersUp >= 3) {
                setGestureStatus('🖐️ Palm - Moving');
                const newX = (handCenterX - 0.5) * 3;
                const newY = (0.5 - handCenterY) * 2;
                setModelPosition([newX, newY, -2]);
                setModelVelocity([0, 0, 0]);
            }
            // Peace sign - rotate
            else if (indexUp && middleUp && !ringUp && !pinkyUp) {
                setGestureStatus('✌️ Peace - Rotating');
                if (prevHandsPos.current[0]) {
                    const deltaX = (handCenterX - prevHandsPos.current[0].x) * 8;
                    setModelRotation(prev => [prev[0], prev[1] + deltaX, prev[2]]);
                }
            }
            // Pointing - precise move (flip X for mirror)
            else if (indexUp && !middleUp) {
                setGestureStatus('👆 Pointing');
                const newX = (indexTip.x - 0.5) * 3;
                const newY = (0.5 - indexTip.y) * 2;
                setModelPosition([newX, newY, -2]);
            }

            prevHandsPos.current[0] = { x: handCenterX, y: handCenterY };
        }

    }, []);

    // Initialize MediaPipe Hands
    const initHandTracking = useCallback(() => {
        if (!videoRef.current || handsRef.current) return;

        const hands = new Hands({
            locateFile: (file) => {
                return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
            }
        });

        hands.setOptions({
            maxNumHands: 2,  // Enable two-hand tracking
            modelComplexity: 1,
            minDetectionConfidence: 0.7,
            minTrackingConfidence: 0.5
        });

        hands.onResults((results) => {
            // Draw hand landmarks
            if (canvasRef.current && results.image) {
                const ctx = canvasRef.current.getContext('2d');
                canvasRef.current.width = results.image.width;
                canvasRef.current.height = results.image.height;
                ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);

                if (results.multiHandLandmarks) {
                    results.multiHandLandmarks.forEach((landmarks, handIdx) => {
                        const color = handIdx === 0 ? '#00ff88' : '#ff8800';
                        ctx.strokeStyle = color;
                        ctx.lineWidth = 2;

                        // Draw connections
                        const connections = [
                            [0, 1], [1, 2], [2, 3], [3, 4],
                            [0, 5], [5, 6], [6, 7], [7, 8],
                            [5, 9], [9, 10], [10, 11], [11, 12],
                            [9, 13], [13, 14], [14, 15], [15, 16],
                            [13, 17], [17, 18], [18, 19], [19, 20],
                            [0, 17]
                        ];

                        connections.forEach(([i, j]) => {
                            ctx.beginPath();
                            ctx.moveTo(landmarks[i].x * canvasRef.current.width,
                                landmarks[i].y * canvasRef.current.height);
                            ctx.lineTo(landmarks[j].x * canvasRef.current.width,
                                landmarks[j].y * canvasRef.current.height);
                            ctx.stroke();
                        });

                        // Draw points
                        landmarks.forEach(point => {
                            ctx.beginPath();
                            ctx.arc(point.x * canvasRef.current.width,
                                point.y * canvasRef.current.height,
                                4, 0, 2 * Math.PI);
                            ctx.fillStyle = color;
                            ctx.fill();
                        });
                    });
                }
            }

            processHandLandmarks(results.multiHandLandmarks, results.multiHandedness);
        });

        handsRef.current = hands;

        const camera = new Camera(videoRef.current, {
            onFrame: async () => {
                if (handsRef.current && videoRef.current) {
                    await handsRef.current.send({ image: videoRef.current });
                }
            },
            width: 640,
            height: 480
        });
        cameraRef.current = camera;
        camera.start();
    }, [processHandLandmarks]);

    // VGGT Depth WebSocket
    const connectDepthStream = useCallback(() => {
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        wsRef.current = new WebSocket(`${protocol}//localhost:8000/ws/depth`);

        wsRef.current.onmessage = (event) => {
            const blob = event.data;
            const url = URL.createObjectURL(blob);

            // Load depth image into texture
            const img = new Image();
            img.onload = () => {
                if (depthCanvasRef.current) {
                    const ctx = depthCanvasRef.current.getContext('2d');
                    depthCanvasRef.current.width = img.width;
                    depthCanvasRef.current.height = img.height;
                    ctx.drawImage(img, 0, 0);

                    // Create Three.js texture
                    const texture = new THREE.CanvasTexture(depthCanvasRef.current);
                    setDepthTexture(texture);
                }
                URL.revokeObjectURL(url);
            };
            img.src = url;
        };

        wsRef.current.onopen = () => console.log('Depth stream connected');
        wsRef.current.onerror = (e) => console.error('Depth stream error:', e);
    }, []);

    // Send frames for depth
    useEffect(() => {
        if (!depthEnabled || !isPlaying || !videoRef.current) return;

        const sendDepthFrame = () => {
            if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
            if (!videoRef.current || videoRef.current.readyState < 2) return;

            const canvas = document.createElement('canvas');
            canvas.width = 518;
            canvas.height = 392;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(videoRef.current, 0, 0, 518, 392);

            canvas.toBlob((blob) => {
                if (blob && wsRef.current?.readyState === WebSocket.OPEN) {
                    wsRef.current.send(blob);
                }
            }, 'image/jpeg', 0.7);
        };

        const interval = setInterval(sendDepthFrame, 100); // 10 FPS for depth
        return () => clearInterval(interval);
    }, [depthEnabled, isPlaying]);

    const startAR = async () => {
        try {
            const constraints = selectedDeviceId
                ? { video: { deviceId: { exact: selectedDeviceId }, width: 640, height: 480 } }
                : { video: { facingMode: { ideal: 'environment' }, width: 640, height: 480 } };

            const stream = await navigator.mediaDevices.getUserMedia(constraints);
            if (videoRef.current) {
                videoRef.current.srcObject = stream;
                videoRef.current.onloadedmetadata = () => {
                    videoRef.current.play();
                    setIsPlaying(true);
                    setTimeout(() => initHandTracking(), 500);
                };
            }
        } catch (err) {
            console.error("Camera error:", err);
        }
    };

    const stopAR = () => {
        if (cameraRef.current) {
            cameraRef.current.stop();
            cameraRef.current = null;
        }
        if (handsRef.current) {
            handsRef.current.close();
            handsRef.current = null;
        }
        if (wsRef.current) {
            wsRef.current.close();
            wsRef.current = null;
        }
        if (videoRef.current?.srcObject) {
            videoRef.current.srcObject.getTracks().forEach(track => track.stop());
            videoRef.current.srcObject = null;
        }
        setIsPlaying(false);
        setDepthEnabled(false);
        setIsLifted(false);
    };

    const toggleDepth = () => {
        if (!depthEnabled) {
            connectDepthStream();
            setDepthEnabled(true);
        } else {
            if (wsRef.current) {
                wsRef.current.close();
                wsRef.current = null;
            }
            setDepthEnabled(false);
            setDepthTexture(null);
        }
    };

    const handleCameraChange = (e) => {
        const newDeviceId = e.target.value;
        setSelectedDeviceId(newDeviceId);
        if (isPlaying) {
            stopAR();
            setTimeout(() => startAR(), 100);
        }
    };

    useEffect(() => {
        return () => stopAR();
    }, []);

    return (
        <>
            <div className="page-header">
                <h1 className="page-title">AR Viewer</h1>
                <div className="header-actions">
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

                    {isPlaying && (
                        <button
                            onClick={toggleDepth}
                            className={`btn ${depthEnabled ? 'btn-primary' : 'btn-secondary'}`}
                            title="Toggle VGGT Depth Occlusion"
                        >
                            <Layers size={16} />
                            {depthEnabled ? 'Depth ON' : 'Depth OFF'}
                        </button>
                    )}

                    <button
                        onClick={isPlaying ? stopAR : startAR}
                        className={`btn ${isPlaying ? 'btn-danger' : 'btn-success'}`}
                    >
                        {isPlaying ? <Pause /> : <Play />}
                        {isPlaying ? 'Stop AR' : 'Start AR'}
                    </button>
                </div>
            </div>

            <div className="ar-viewport">
                <video
                    ref={videoRef}
                    className="ar-video-background"
                    muted
                    playsInline
                />

                <canvas ref={canvasRef} className="ar-hand-overlay" />
                <canvas ref={depthCanvasRef} style={{ display: 'none' }} />

                {!isPlaying ? (
                    <div className="ar-placeholder">
                        <Move3D size={64} />
                        <h3>AR + Hand Gesture + VGGT Depth</h3>
                        <p>Control the spaceship with your hands!</p>
                        <div className="gesture-guide">
                            <div>🖐️ <strong>Palm</strong> - Grab & move</div>
                            <div>👊 <strong>Fist</strong> - Push away</div>
                            <div>✌️ <strong>Peace</strong> - Rotate</div>
                            <div>🙌 <strong>Two hands</strong> - Lift up!</div>
                        </div>
                    </div>
                ) : (
                    <Canvas
                        className="ar-canvas"
                        camera={{ position: [0, 0, 0], fov: 60 }}
                        gl={{ alpha: true }}
                    >
                        <Suspense fallback={null}>
                            <ambientLight intensity={2.5} />
                            <directionalLight position={[5, 10, 5]} intensity={3} castShadow />
                            <directionalLight position={[-5, -5, 5]} intensity={2} />
                            <pointLight position={[-5, 5, -5]} intensity={1.5} color="#ffeedd" />
                            <pointLight position={[5, -5, 5]} intensity={1} color="#eeddff" />

                            {depthEnabled && <DepthOcclusionPlane depthTexture={depthTexture} />}

                            <Model
                                url={modelPath}
                                position={modelPosition}
                                rotation={modelRotation}
                                scale={modelScale}
                                velocity={modelVelocity}
                                isLifted={isLifted}
                            />
                        </Suspense>
                    </Canvas>
                )}

                {isPlaying && (
                    <div className="gesture-status">
                        <Hand size={16} />
                        <span>{gestureStatus}</span>
                        {depthEnabled && <span className="depth-badge">VGGT</span>}
                    </div>
                )}
            </div>

            {isPlaying && (
                <div className="ar-controls">
                    <div className="ar-control-group">
                        <label>Model Size</label>
                        <input
                            type="range"
                            min="0.02"
                            max="0.15"
                            step="0.005"
                            value={modelScale}
                            onChange={(e) => setModelScale(parseFloat(e.target.value))}
                        />
                        <span>{modelScale.toFixed(3)}</span>
                    </div>
                </div>
            )}

            <div className="ar-instructions">
                <p><strong>Controls:</strong> 🖐️ Palm=Move • 👊 Fist=Push • ✌️ Peace=Rotate • 🙌 Two Hands=Lift • Toggle "Depth" for VGGT occlusion</p>
            </div>
        </>
    );
};

export default ARViewer;
