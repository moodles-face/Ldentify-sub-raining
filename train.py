import argparse
import logging
from ultralytics import YOLO

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

def parse_args():
    parser = argparse.ArgumentParser(description='YOLO零件检测模型训练脚本')
    parser.add_argument('--model', type=str, default='yolo11m.pt', help='预训练模型名称或路径')
    parser.add_argument('--data', type=str, default='Mechanical/mech_parts.yaml', help='数据集配置文件路径')
    parser.add_argument('--epochs', type=int, default=100, help='训练轮数')
    parser.add_argument('--batch', type=int, default=8, help='批次大小')
    parser.add_argument('--imgsz', type=int, default=640, help='输入图片尺寸')
    parser.add_argument('--device', type=int, default=0, help='GPU设备ID，-1表示CPU')
    parser.add_argument('--workers', type=int, default=4, help='数据加载进程数')
    parser.add_argument('--patience', type=int, default=10, help='早停耐心值')
    parser.add_argument('--lr0', type=float, default=0.01, help='初始学习率')
    parser.add_argument('--name', type=str, default='yolov11_train', help='实验名称')
    return parser.parse_args()

def main():
    args = parse_args()
    
    logger.info(f"加载模型: {args.model}")
    model = YOLO(args.model)
    
    logger.info(f"开始训练，数据集: {args.data}")
    results = model.train(
        data=args.data,
        epochs=args.epochs,
        imgsz=args.imgsz,
        batch=args.batch,
        device=args.device,
        workers=args.workers,
        name=args.name,
        patience=args.patience,
        lr0=args.lr0,
        hsv_h=0.01,
        hsv_s=0.5,
        hsv_v=0.3,
        fliplr=0.3,
        augment=True,
    )
    
    logger.info("训练完成！")

if __name__ == '__main__':
    main()
