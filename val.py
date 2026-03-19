import argparse
import logging
from ultralytics import YOLO

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

def parse_args():
    parser = argparse.ArgumentParser(description='YOLO模型验证脚本')
    parser.add_argument('--model', type=str, default='runs/detect/yolov11_01_30/weights/best.pt', help='模型路径')
    parser.add_argument('--data', type=str, default='Mechanical/mech_parts.yaml', help='数据集配置文件路径')
    parser.add_argument('--split', type=str, default='test', choices=['val', 'test'], help='验证集划分')
    parser.add_argument('--conf', type=float, default=0.5, help='置信度阈值')
    return parser.parse_args()

def main():
    args = parse_args()
    
    logger.info(f"加载模型: {args.model}")
    model = YOLO(args.model)
    
    logger.info(f"开始验证，使用{args.split}集")
    metrics = model.val(
        data=args.data,
        split=args.split,
        conf=args.conf
    )
    
    logger.info(f"验证完成！")
    logger.info(f"mAP50: {metrics.box.map50:.4f}")
    logger.info(f"mAP50-95: {metrics.box.map:.4f}")

if __name__ == '__main__':
    main()
