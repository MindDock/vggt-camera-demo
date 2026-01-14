#!/bin/bash

echo "================================"
echo "VGGT Camera Demo 安装脚本"
echo "================================"
echo ""

# 检查Python版本
echo "检查Python版本..."
python_version=$(python3 --version 2>&1 | awk '{print $2}')
echo "当前Python版本: $python_version"

# 创建虚拟环境
echo ""
echo "创建虚拟环境..."
python3 -m venv venv

# 激活虚拟环境
echo "激活虚拟环境..."
source venv/bin/activate

# 升级pip
echo ""
echo "升级pip..."
pip install --upgrade pip

# 安装依赖
echo ""
echo "安装依赖 (这可能需要几分钟)..."
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu118
pip install opencv-python numpy Pillow tqdm einops

echo ""
echo "安装VGGT (首次运行会下载约4GB模型)..."
pip install git+https://github.com/facebookresearch/vggt.git

echo ""
echo "================================"
echo "✓ 安装完成!"
echo "================================"
echo ""
echo "快速开始:"
echo "  1. 激活环境: source venv/bin/activate"
echo "  2. 运行demo: python demo_realtime_depth.py"
echo ""
echo "查看 README.md 了解更多信息"
