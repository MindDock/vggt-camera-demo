#!/usr/bin/env python3
"""
VGGT 最简单的Demo - 单张图片深度估计
适合快速测试模型是否正常工作
"""

import cv2
import torch
import numpy as np
from PIL import Image
import sys

def preprocess_image(image_path):
    """预处理单张图像"""
    img = Image.open(image_path).convert('RGB')

    # 调整大小
    target_size = (512, 384)
    img = img.resize(target_size, Image.BILINEAR)

    # 转换为tensor
    img_np = np.array(img).astype(np.float32) / 255.0
    img_tensor = torch.from_numpy(img_np).permute(2, 0, 1).unsqueeze(0)

    return img_tensor, img

def main():
    if len(sys.argv) < 2:
        print("使用方法: python demo_simple.py <图片路径>")
        print("或者从摄像头捕获: python demo_simple.py camera")
        return

    print("加载模型...")
    device = "cuda" if torch.cuda.is_available() else "cpu"
    print(f"设备: {device}")

    try:
        from vggt.models.vggt import VGGT
        model = VGGT.from_pretrained("facebook/VGGT-1B").to(device)
        model.eval()
        print("模型加载成功!\n")
    except Exception as e:
        print(f"错误: {e}")
        return

    # 获取图像
    if sys.argv[1].lower() == "camera":
        print("从摄像头捕获图像...")
        cap = cv2.VideoCapture(0)
        ret, frame = cap.read()
        cap.release()

        if not ret:
            print("无法读取摄像头")
            return

        # 保存临时图像
        temp_path = "temp_capture.jpg"
        cv2.imwrite(temp_path, frame)
        image_path = temp_path
    else:
        image_path = sys.argv[1]

    print(f"处理图像: {image_path}")

    # 预处理
    img_tensor, original_img = preprocess_image(image_path)
    img_tensor = img_tensor.to(device)

    # 推理
    print("运行推理...")
    with torch.no_grad():
        predictions = model(img_tensor)

    print("生成可视化...")

    # 提取深度图
    depth = predictions["depth"][0, 0].cpu().numpy()

    # 归一化并上色
    depth_normalized = (depth - depth.min()) / (depth.max() - depth.min())
    depth_uint8 = (depth_normalized * 255).astype(np.uint8)
    depth_colored = cv2.applyColorMap(depth_uint8, cv2.COLORMAP_TURBO)

    # 转换原图为numpy
    original_np = cv2.cvtColor(np.array(original_img), cv2.COLOR_RGB2BGR)

    # 确保尺寸匹配
    depth_colored = cv2.resize(depth_colored, (original_np.shape[1], original_np.shape[0]))

    # 并排显示
    combined = np.hstack([original_np, depth_colored])

    # 保存结果
    output_path = "output_depth.jpg"
    cv2.imwrite(output_path, combined)
    print(f"结果已保存: {output_path}")

    # 显示
    cv2.imshow("Original | Depth", combined)
    print("\n按任意键关闭窗口...")
    cv2.waitKey(0)
    cv2.destroyAllWindows()

    # 打印额外信息
    print("\n模型输出包含:")
    for key in predictions.keys():
        if isinstance(predictions[key], torch.Tensor):
            print(f"  - {key}: {predictions[key].shape}")

if __name__ == "__main__":
    main()
