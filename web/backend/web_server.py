import cv2
import torch
import numpy as np
import io
import asyncio
from PIL import Image
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
import uvicorn
import base64
import json

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Allow all origins for dev
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Global model variable
model = None
device = "cuda" if torch.cuda.is_available() else "cpu"

@asynccontextmanager
async def lifespan(app: FastAPI):
    global model
    print(f"Loading VGGT model on {device}...")
    try:
        from vggt.models.vggt import VGGT
        model = VGGT.from_pretrained("facebook/VGGT-1B").to(device)
        model.eval()
        print("VGGT Model loaded successfully!")
    except Exception as e:
        print(f"Failed to load VGGT model: {e}")
    yield
    print("Shutting down...")

app.router.lifespan_context = lifespan

def preprocess_image(image_bytes):
    try:
        img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
        target_size = (518, 392)  # Must be multiples of patch size 14
        img = img.resize(target_size, Image.BILINEAR)
        img_np = np.array(img).astype(np.float32) / 255.0
        img_tensor = torch.from_numpy(img_np).permute(2, 0, 1).unsqueeze(0)
        return img_tensor, img
    except Exception as e:
        print(f"Error preprocessing image: {e}")
        return None, None

def colorize_depth(depth_map):
    depth_normalized = (depth_map - depth_map.min()) / (depth_map.max() - depth_map.min() + 1e-8)
    depth_uint8 = (depth_normalized * 255).astype(np.uint8)
    depth_colored = cv2.applyColorMap(depth_uint8, cv2.COLORMAP_TURBO)
    return depth_colored

@app.websocket("/ws/depth")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    print("WebSocket connected")
    try:
        while True:
            data = await websocket.receive_bytes()
            
            if model is None:
                print("ERROR: Model not loaded, cannot process frame")
                continue

            img_tensor, original_img = preprocess_image(data)
            if img_tensor is None:
                print("ERROR: Failed to preprocess image")
                continue

            try:
                img_tensor = img_tensor.to(device)
                
                with torch.no_grad():
                    predictions = model(img_tensor)

                if "depth" not in predictions:
                    print("ERROR: Model did not return depth prediction")
                    continue
                    
                depth = predictions["depth"][0, 0].cpu().numpy()
                depth_colored = colorize_depth(depth)

                _, buffer = cv2.imencode('.jpg', depth_colored)
                depth_bytes = buffer.tobytes()
                
                await websocket.send_bytes(depth_bytes)
                
            except Exception as inference_error:
                print(f"ERROR during inference: {inference_error}")
                import traceback
                traceback.print_exc()
                continue

    except WebSocketDisconnect:
        print("WebSocket disconnected")
    except Exception as e:
        print(f"WebSocket error: {e}")
        import traceback
        traceback.print_exc()

@app.post("/api/capture")
async def capture_3d(files: list[UploadFile] = File(...)):
    if model is None:
        return {"error": "Model not loaded"}

    print(f"Processing {len(files)} images for 3D capture...")
    
    processed_tensors = []
    original_images = []
    
    for file in files:
        content = await file.read()
        img_tensor, original_img = preprocess_image(content)
        if img_tensor is not None:
            processed_tensors.append(img_tensor.squeeze(0))
            original_images.append(np.array(original_img))
    
    if not processed_tensors:
        return {"error": "No valid images processed"}
         
    batch = torch.stack(processed_tensors, dim=0).to(device)

    try:
        with torch.no_grad():
            predictions = model(batch)
        
        all_points = []
        all_colors = []
        
        # Check if model provides world_points directly
        if "world_points" in predictions:
            world_pts = predictions["world_points"].cpu().numpy()
            print(f"world_points shape: {world_pts.shape}")
            
            # Handle different possible shapes
            if len(world_pts.shape) == 5:
                # Shape: [B, N, H, W, 3] - batch, num_views, height, width, 3
                B, N, H, W, _ = world_pts.shape
                for b in range(B):
                    for n in range(N):
                        pts = world_pts[b, n].reshape(-1, 3)
                        pts = pts[::8]  # Sample less for multi-batch
                        
                        img = original_images[min(b * N + n, len(original_images) - 1)]
                        colors = img.reshape(-1, 3)[::8]
                        
                        all_points.append(pts)
                        all_colors.append(colors)
            elif len(world_pts.shape) == 4:
                # Shape: [N, H, W, 3]
                N, H, W, _ = world_pts.shape
                for idx in range(N):
                    pts = world_pts[idx].reshape(-1, 3)
                    pts = pts[::4]
                    
                    img = original_images[idx]
                    colors = img.reshape(-1, 3)[::4]
                    
                    all_points.append(pts)
                    all_colors.append(colors)
            else:
                # Unknown shape, fallback to depth
                print(f"Unknown world_points shape, using depth fallback")
                raise ValueError("Using depth fallback")
        else:
            # Fallback: use depth map for back-projection
            depth = predictions["depth"].cpu().numpy()  # [N, 1, H, W]
            N = depth.shape[0]
            H, W = depth.shape[2], depth.shape[3]
            
            # Camera intrinsics (approximate)
            fx = fy = W * 1.2
            cx, cy = W / 2, H / 2
            
            for idx in range(N):
                d = depth[idx, 0]
                
                # Create pixel coordinate grid
                y, x = np.mgrid[0:H, 0:W]
                
                # Back-project to 3D
                z = d
                x_3d = (x - cx) * z / fx
                y_3d = (y - cy) * z / fy
                
                pts = np.stack([x_3d, -y_3d, -z], axis=-1).reshape(-1, 3)
                
                # Sample every 4th point
                pts = pts[::4]
                
                # Get colors
                img = original_images[idx]
                colors = img.reshape(-1, 3)[::4]
                
                all_points.append(pts)
                all_colors.append(colors)
        
        # Combine all frames
        combined_points = np.concatenate(all_points, axis=0)
        combined_colors = np.concatenate(all_colors, axis=0)
        
        # Filter out invalid points (NaN, Inf, or too far)
        valid_mask = ~np.isnan(combined_points).any(axis=1)
        valid_mask &= ~np.isinf(combined_points).any(axis=1)
        valid_mask &= np.abs(combined_points).max(axis=1) < 10  # Limit range
        
        combined_points = combined_points[valid_mask]
        combined_colors = combined_colors[valid_mask]
        
        # Limit total points for performance
        max_points = 50000
        if len(combined_points) > max_points:
            indices = np.random.choice(len(combined_points), max_points, replace=False)
            combined_points = combined_points[indices]
            combined_colors = combined_colors[indices]
        
        print(f"Generated {len(combined_points)} points")
        
        return {
            "status": "success",
            "points": combined_points.flatten().tolist(),
            "colors": combined_colors.flatten().tolist(),
            "pointCount": len(combined_points)
        }
        
    except Exception as e:
        print(f"3D capture error: {e}")
        import traceback
        traceback.print_exc()
        return {"error": str(e)}


@app.post("/api/capture-cloud")
async def capture_3d_cloud(files: list[UploadFile] = File(...)):
    """
    Use HuggingFace VGGT Space API for cloud-based 3D reconstruction.
    Better quality than local, requires internet connection.
    Note: Space runs on ZeroGPU and may take time to wake up.
    """
    import tempfile
    import os
    import time
    
    print(f"Processing {len(files)} images via HuggingFace API...")
    
    try:
        from gradio_client import Client, handle_file
        
        # Save uploaded files temporarily
        temp_files = []
        for i, file in enumerate(files):
            content = await file.read()
            temp_path = f"/tmp/vggt_frame_{i}.jpg"
            with open(temp_path, "wb") as f:
                f.write(content)
            temp_files.append(temp_path)
        
        # Connect to HuggingFace Space with retry
        print("Connecting to facebook/vggt Space (may take time to wake up)...")
        
        max_retries = 3
        client = None
        last_error = None
        
        for attempt in range(max_retries):
            try:
                # gradio_client will auto-detect HF_TOKEN from environment
                client = Client("facebook/vggt")
                print(f"Connected to HuggingFace Space on attempt {attempt + 1}")
                break
            except Exception as e:
                last_error = e
                print(f"Connection attempt {attempt + 1} failed: {e}")
                if attempt < max_retries - 1:
                    wait_time = (attempt + 1) * 5
                    print(f"Retrying in {wait_time} seconds...")
                    time.sleep(wait_time)
        
        if client is None:
            # Clean up temp files
            for f in temp_files:
                try:
                    os.remove(f)
                except:
                    pass
            return {
                "error": f"Failed to connect to HuggingFace Space after {max_retries} attempts",
                "details": str(last_error),
                "hint": "The Space may be sleeping or overloaded. Try again in a few minutes, or use Local mode."
            }
        
        # Call the prediction API
        print("Sending images to HuggingFace VGGT...")
        try:
            result = client.predict(
                images=[handle_file(f) for f in temp_files],
                api_name="/predict"
            )
            print(f"HuggingFace API response type: {type(result)}")
        except Exception as pred_error:
            # Try alternative API endpoints
            print(f"Primary API failed: {pred_error}, trying alternatives...")
            try:
                # Some spaces use different API names
                result = client.predict(
                    [handle_file(f) for f in temp_files],
                    api_name="/infer"  
                )
            except:
                try:
                    result = client.predict(
                        handle_file(temp_files[0]) if len(temp_files) == 1 else [handle_file(f) for f in temp_files]
                    )
                except Exception as final_error:
                    raise Exception(f"All API endpoints failed. Last error: {final_error}")
        
        # Clean up temp files
        for f in temp_files:
            try:
                os.remove(f)
            except:
                pass
        
        # Parse the result - this depends on what the Space returns
        if isinstance(result, dict):
            return {
                "status": "success",
                "source": "huggingface",
                "data": result
            }
        elif isinstance(result, str):
            # If it's a file path, read and return
            return {
                "status": "success",
                "source": "huggingface",
                "resultPath": result
            }
        elif isinstance(result, tuple):
            # Many Gradio apps return tuples
            return {
                "status": "success",
                "source": "huggingface",
                "data": [str(r) for r in result],
                "message": "Processing complete. Check results."
            }
        else:
            return {
                "status": "success",
                "source": "huggingface",
                "message": "Processing complete. Check HuggingFace Space for visualization.",
                "resultType": str(type(result))
            }
            
    except ImportError:
        return {"error": "gradio_client not installed. Run: pip install gradio_client"}
    except Exception as e:
        print(f"HuggingFace API error: {e}")
        import traceback
        traceback.print_exc()
        
        error_msg = str(e)
        hint = "Try using Local mode instead."
        
        if "Expecting value" in error_msg or "JSONDecodeError" in error_msg:
            hint = "The HuggingFace Space is starting up (ZeroGPU). Please wait 1-2 minutes and try again, or use Local mode."
        elif "timeout" in error_msg.lower():
            hint = "Request timed out. The Space may be busy. Try again later or use Local mode."
        elif "quota" in error_msg.lower():
            hint = "GPU quota exceeded. Try again later or use Local mode."
            
        return {
            "error": error_msg,
            "hint": hint
        }


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=8000)
