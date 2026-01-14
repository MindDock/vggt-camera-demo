#!/usr/bin/env python3
"""
VGGT 实时深度图可视化 Demo
使用摄像头实时捕获图像并生成深度图
"""

import cv2
import torch
import numpy as np
from PIL import Image
import time

def preprocess_image(frame):
    """预处理单帧图像"""
    # 转换为PIL图像
    img = Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))

    # 调整大小到合适的分辨率
    target_size = (512, 384)  # 宽x高
    img = img.resize(target_size, Image.BILINEAR)

    # 转换为tensor
    img_np = np.array(img).astype(np.float32) / 255.0
    img_tensor = torch.from_numpy(img_np).permute(2, 0, 1)  # HWC -> CHW

    # 添加batch维度
    img_tensor = img_tensor.unsqueeze(0)  # [1, 3, H, W]

    return img_tensor

def visualize_depth(depth_map):
    """将深度图转换为彩色可视化"""
    # 归一化到0-1
    depth_normalized = (depth_map - depth_map.min()) / (depth_map.max() - depth_map.min() + 1e-8)

    # 转换为0-255
    depth_uint8 = (depth_normalized * 255).astype(np.uint8)

    # 应用颜色映射
    depth_colored = cv2.applyColorMap(depth_uint8, cv2.COLORMAP_TURBO)

    return depth_colored

def main():
    print("初始化 VGGT 模型...")

    # 检查设备
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"使用设备: {device}")

    # 加载模型
    try:
        from vggt.models.vggt import VGGT
        model = VGGT.from_pretrained("facebook/VGGT-1B").to(device)
        model.eval()
        print("模型加载成功!")
    except Exception as e:
        print(f"模型加载失败: {e}")
        print("请确保已安装 vggt: pip install git+https://github.com/facebookresearch/vggt.git")
        return

    # 打开摄像头
    print("打开摄像头...")
    cap = cv2.VideoCapture(0)

    if not cap.isOpened():
        print("无法打开摄像头")
        return

    # 设置摄像头分辨率
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)

    print("\n========== 使用说明 ==========")
    print("按 'q' 退出")
    print("按 's' 保存当前深度图")
    print("按 'p' 暂停/继续")
    print("==============================\n")

    paused = False
    frame_count = 0
    fps_list = []

    while True:
        if not paused:
            ret, frame = cap.read()
            if not ret:
                print("无法读取摄像头帧")
                break

            frame_count += 1
            start_time = time.time()

            # 预处理图像
            img_tensor = preprocess_image(frame).to(device)

            # 推理
            with torch.no_grad():
                predictions = model(img_tensor)

            # 提取深度图
            depth = predictions["depth"][0, 0].cpu().numpy()  # [H, W]

            # 调整深度图大小以匹配原始帧
            depth_resized = cv2.resize(depth, (frame.shape[1], frame.shape[0]))

            # 可视化深度图
            depth_colored = visualize_depth(depth_resized)

            # 计算FPS
            end_time = time.time()
            fps = 1.0 / (end_time - start_time)
            fps_list.append(fps)
            if len(fps_list) > 30:
                fps_list.pop(0)
            avg_fps = np.mean(fps_list)

            # 在图像上显示信息
            cv2.putText(frame, f"FPS: {avg_fps:.1f}", (10, 30),
                       cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 255, 0), 2)
            cv2.putText(depth_colored, f"Depth Map", (10, 30),
                       cv2.FONT_HERSHEY_SIMPLEX, 1, (255, 255, 255), 2)

            # 并排显示原图和深度图
            combined = np.hstack([frame, depth_colored])

            # 缩放显示窗口（如果太大）
            max_width = 1400
            if combined.shape[1] > max_width:
                scale = max_width / combined.shape[1]
                new_width = int(combined.shape[1] * scale)
                new_height = int(combined.shape[0] * scale)
                combined = cv2.resize(combined, (new_width, new_height))

            cv2.imshow("VGGT Real-time Depth Estimation", combined)

        # 处理按键
        key = cv2.waitKey(1) & 0xFF

        if key == ord('q'):
            print("退出...")
            break
        elif key == ord('s'):
            # 保存当前结果
            timestamp = int(time.time())
            cv2.imwrite(f"depth_output_{timestamp}.png", depth_colored)
            cv2.imwrite(f"original_{timestamp}.png", frame)
            print(f"已保存图像: depth_output_{timestamp}.png")
        elif key == ord('p'):
            paused = not paused
            status = "暂停" if paused else "继续"
            print(f"状态: {status}")

    # 释放资源
    cap.release()
    cv2.destroyAllWindows()
    print(f"\n总共处理帧数: {frame_count}")
    print(f"平均FPS: {np.mean(fps_list):.2f}")

if __name__ == "__main__":
    main()
