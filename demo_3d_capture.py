#!/usr/bin/env python3
"""
VGGT 多角度3D点云捕获 Demo
按空格键捕获多个视角，生成3D点云
"""

import cv2
import torch
import numpy as np
from PIL import Image
import time

def preprocess_images(frames):
    """预处理多帧图像"""
    processed = []
    target_size = (512, 384)

    for frame in frames:
        img = Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
        img = img.resize(target_size, Image.BILINEAR)
        img_np = np.array(img).astype(np.float32) / 255.0
        img_tensor = torch.from_numpy(img_np).permute(2, 0, 1)
        processed.append(img_tensor)

    # Stack成batch
    batch = torch.stack(processed, dim=0)  # [N, 3, H, W]
    return batch

def save_point_cloud(points, colors, filename):
    """保存点云为PLY格式"""
    # 过滤无效点
    valid_mask = ~np.isnan(points).any(axis=1)
    points = points[valid_mask]
    colors = colors[valid_mask]

    # 写入PLY文件
    with open(filename, 'w') as f:
        # 写入头部
        f.write("ply\n")
        f.write("format ascii 1.0\n")
        f.write(f"element vertex {len(points)}\n")
        f.write("property float x\n")
        f.write("property float y\n")
        f.write("property float z\n")
        f.write("property uchar red\n")
        f.write("property uchar green\n")
        f.write("property uchar blue\n")
        f.write("end_header\n")

        # 写入点数据
        for point, color in zip(points, colors):
            f.write(f"{point[0]} {point[1]} {point[2]} ")
            f.write(f"{int(color[0])} {int(color[1])} {int(color[2])}\n")

    print(f"点云已保存: {filename} ({len(points)} 个点)")

def main():
    print("初始化 VGGT 模型...")

    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"使用设备: {device}")

    try:
        from vggt.models.vggt import VGGT
        model = VGGT.from_pretrained("facebook/VGGT-1B").to(device)
        model.eval()
        print("模型加载成功!")
    except Exception as e:
        print(f"模型加载失败: {e}")
        return

    # 打开摄像头
    cap = cv2.VideoCapture(0)
    if not cap.isOpened():
        print("无法打开摄像头")
        return

    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)

    print("\n========== 使用说明 ==========")
    print("按 '空格' 捕获当前帧")
    print("按 'r' 重置/清除已捕获的帧")
    print("按 'g' 生成3D点云")
    print("按 'q' 退出")
    print("建议: 捕获5-10个不同角度的画面")
    print("==============================\n")

    captured_frames = []
    max_frames = 20

    while True:
        ret, frame = cap.read()
        if not ret:
            break

        # 显示信息
        display_frame = frame.copy()
        info_text = f"已捕获: {len(captured_frames)}/{max_frames} 帧"
        cv2.putText(display_frame, info_text, (10, 30),
                   cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 255, 0), 2)

        if len(captured_frames) > 0:
            cv2.putText(display_frame, "按 'g' 生成点云", (10, 60),
                       cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 255), 2)

        cv2.imshow("3D Capture - Press SPACE to capture", display_frame)

        key = cv2.waitKey(1) & 0xFF

        if key == ord('q'):
            break
        elif key == ord(' '):
            if len(captured_frames) < max_frames:
                captured_frames.append(frame.copy())
                print(f"✓ 捕获第 {len(captured_frames)} 帧")
                # 闪烁效果
                cv2.imshow("3D Capture - Press SPACE to capture",
                          np.ones_like(frame) * 255)
                cv2.waitKey(100)
            else:
                print(f"已达到最大帧数 ({max_frames})")
        elif key == ord('r'):
            captured_frames = []
            print("已重置捕获")
        elif key == ord('g'):
            if len(captured_frames) < 2:
                print("需要至少2帧才能生成3D点云")
                continue

            print(f"\n开始处理 {len(captured_frames)} 帧...")

            # 预处理图像
            img_batch = preprocess_images(captured_frames).to(device)

            # 推理
            print("运行模型推理...")
            with torch.no_grad():
                predictions = model(img_batch)

            print("提取3D点云数据...")

            # 提取点云数据
            if "world_points" in predictions:
                points_3d = predictions["world_points"].cpu().numpy()  # [N, H, W, 3]
            else:
                # 如果没有world_points，从深度图手动计算
                print("使用深度图生成点云...")
                depth = predictions["depth"].cpu().numpy()  # [N, 1, H, W]

                # 简单的点云生成（假设已知相机内参）
                H, W = depth.shape[2], depth.shape[3]
                all_points = []
                all_colors = []

                for idx in range(len(captured_frames)):
                    d = depth[idx, 0]

                    # 生成像素坐标网格
                    y, x = np.mgrid[0:H, 0:W]

                    # 假设简单的针孔相机模型
                    fx = fy = W  # 焦距（简化）
                    cx, cy = W / 2, H / 2

                    # 反投影到3D
                    z = d
                    x_3d = (x - cx) * z / fx
                    y_3d = (y - cy) * z / fy

                    pts = np.stack([x_3d, y_3d, z], axis=-1).reshape(-1, 3)

                    # 获取颜色
                    frame_resized = cv2.resize(captured_frames[idx], (W, H))
                    colors = cv2.cvtColor(frame_resized, cv2.COLOR_BGR2RGB).reshape(-1, 3)

                    all_points.append(pts)
                    all_colors.append(colors)

                points_3d = np.concatenate(all_points, axis=0)
                colors_3d = np.concatenate(all_colors, axis=0)

            # 如果模型直接输出了world_points
            if "world_points" in predictions:
                N, H, W, _ = points_3d.shape
                points_3d = points_3d.reshape(-1, 3)

                # 获取对应颜色
                all_colors = []
                for idx in range(N):
                    frame_resized = cv2.resize(captured_frames[idx], (W, H))
                    colors = cv2.cvtColor(frame_resized, cv2.COLOR_BGR2RGB).reshape(-1, 3)
                    all_colors.append(colors)
                colors_3d = np.concatenate(all_colors, axis=0)

            # 保存点云
            timestamp = int(time.time())
            filename = f"pointcloud_{timestamp}.ply"
            save_point_cloud(points_3d, colors_3d, filename)

            print(f"\n✓ 3D点云生成完成!")
            print(f"  文件: {filename}")
            print(f"  可以使用 MeshLab、CloudCompare 或 Open3D 查看")

            # 可以继续捕获更多帧

    cap.release()
    cv2.destroyAllWindows()

if __name__ == "__main__":
    main()
