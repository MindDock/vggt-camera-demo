# VGGT Web Demo: Real-time 3D & AR with Meta VGGT

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Python 3.10+](https://img.shields.io/badge/python-3.10+-blue.svg)](https://www.python.org/downloads/)
[![Node.js 16+](https://img.shields.io/badge/node.js-16+-green.svg)](https://nodejs.org/)

A full-stack web application demonstrating Meta's **VGGT (Visual Geometry Grounded Transformer)** model (CVPR 2025) for real-time depth estimation, 3D reconstruction, and hand-gesture controlled Augmented Reality.

![VGGT Web Demo](web/frontend/public/resources/preview.png)

## ✨ Features

### 🎥 Real-time Depth Estimation
- Live depth visualization via WebSocket streaming
- TURBO colormap for depth perception
- Works with any webcam or mobile camera

### 📷 3D Scanner
- Multi-frame capture for dense 3D reconstruction
- Colored point cloud generation from images
- **Local Mode**: Fast processing with local VGGT model
- **Cloud Mode**: HuggingFace API integration for high-quality results

### 🕹️ AR Viewer with Hand Gestures
- Overlay 3D GLTF models onto real-world scenes
- **MediaPipe Hand Tracking** for gesture control:
  - 🖐️ **Palm** - Grab and move model
  - 👊 **Fist** - Push model away
  - ✌️ **Peace Sign** - Rotate model
  - 🙌 **Two Hands** - Lift and hold model
- Optional VGGT depth occlusion for realistic AR

### 📱 Multi-Device Support
- Switch between laptop webcam and mobile cameras
- Network access for mobile device testing
- Camera selector with auto-detection

## 🛠️ Tech Stack

| Layer | Technologies |
|-------|-------------|
| **Frontend** | React, Vite, Three.js, React Three Fiber, MediaPipe |
| **Backend** | Python, FastAPI, Uvicorn, WebSocket |
| **AI Model** | Meta VGGT-1B (PyTorch) |
| **Styling** | Vanilla CSS with custom design system |

## 📦 Installation

### Prerequisites

- **GPU**: NVIDIA GPU with 8GB+ VRAM recommended (CPU mode available but slower)
- **Python**: 3.10+
- **Node.js**: 16+

### 1. Clone Repository

```bash
git clone https://github.com/MindDock/vggt-camera-demo.git
cd vggt-camera-demo
```

### 2. Backend Setup

```bash
# Create virtual environment
python -m venv venv
source venv/bin/activate  # Mac/Linux
# venv\Scripts\activate   # Windows

# Install dependencies
pip install -r requirements.txt
```

> **Note**: First run will download VGGT model weights (~4GB).

### 3. Frontend Setup

```bash
cd web/frontend
npm install
cd ../..
```

## 🚀 Usage

### One-Click Start

```bash
./start_web.sh
```

This starts both servers:
- **Frontend**: http://localhost:5173
- **Backend API**: http://localhost:8000

### Manual Start

**Terminal 1 - Backend:**
```bash
cd web/backend
uvicorn web_server:app --host 0.0.0.0 --port 8000 --reload
```

**Terminal 2 - Frontend:**
```bash
cd web/frontend
npm run dev
```

## 📱 Mobile & Network Access

To test on a mobile device:

1. Ensure your computer and mobile device are on the **same Wi-Fi network**
2. Run `./start_web.sh`
3. Look for the **Network URL** in terminal (e.g., `http://192.168.1.5:5173`)
4. Open that URL on your mobile browser
5. Grant camera permissions when prompted
6. Use the **Camera Selector** to switch to back camera

> **Tip**: For HTTPS requirement on some browsers, consider using Chrome Port Forwarding or a tool like ngrok.

## 🎮 Controls

### Real-time Depth
| Control | Action |
|---------|--------|
| Camera Selector | Switch between available cameras |
| Play/Stop | Toggle depth stream |

### 3D Scanner
| Control | Action |
|---------|--------|
| 📷 Camera Button | Capture frame |
| Local/Cloud Toggle | Switch processing mode |
| Generate 3D | Create point cloud |
| Mouse Drag | Rotate 3D view |
| Scroll | Zoom in/out |

### AR Viewer
| Gesture | Action |
|---------|--------|
| 🖐️ Open Palm | Move model to hand position |
| 👊 Closed Fist | Push model with momentum |
| ✌️ Peace Sign | Rotate model |
| 👆 Point | Precise positioning |
| 🙌 Two Hands Cup | Lift and hold model |
| Scale Slider | Adjust model size |

## ☁️ Cloud Mode (HuggingFace)

The 3D Scanner supports cloud processing via the [facebook/vggt](https://huggingface.co/spaces/facebook/vggt) HuggingFace Space:

```bash
# Optional: Set HuggingFace token for priority access
export HF_TOKEN="your_token_here"
./start_web.sh
```

> **Note**: The Space runs on ZeroGPU and may take 1-2 minutes to wake up on first request.

## 📁 Project Structure

```
vggt-camera-demo/
├── web/
│   ├── backend/
│   │   └── web_server.py      # FastAPI server with WebSocket
│   └── frontend/
│       ├── src/
│       │   ├── components/
│       │   │   ├── ARViewer.jsx      # AR + hand gesture control
│       │   │   ├── RealtimeDepth.jsx # Live depth streaming
│       │   │   └── Scanner3D.jsx     # Multi-frame 3D capture
│       │   ├── App.jsx
│       │   └── index.css             # Design system
│       └── public/resources/         # 3D models
├── demo_*.py                  # Standalone Python demos
├── requirements.txt
├── start_web.sh              # One-click launcher
└── README.md
```

## 🔧 Troubleshooting

### Model Loading Issues
- Ensure you have enough disk space (~4GB for model weights)
- Check CUDA availability: `python -c "import torch; print(torch.cuda.is_available())"`

### Camera Not Detected
- Grant browser camera permissions
- For iPhone Continuity Camera: ensure FaceTime can detect it first
- Try refreshing camera list with the 🔄 button

### HuggingFace API Errors
- Space may be sleeping (ZeroGPU) - wait 1-2 minutes and retry
- Use Local mode as fallback

## 📄 License

This project is open source under the [MIT License](LICENSE).

**Important**: The VGGT model architecture and pre-trained weights are provided by Meta Research under their own license. See [facebookresearch/vggt](https://github.com/facebookresearch/vggt) for model licensing details.

## 🙏 Credits

- **Model**: [Meta Research - VGGT](https://github.com/facebookresearch/vggt) (CVPR 2025)
- **Hand Tracking**: [MediaPipe](https://developers.google.com/mediapipe)
- **3D Assets**: [Sketchfab](https://sketchfab.com) (CC BY 4.0)

## 🤝 Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

---

*Built with ❤️ by [MindDock AI](https://github.com/MindDock)*

