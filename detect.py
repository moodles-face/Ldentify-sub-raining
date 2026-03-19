import argparse
import logging
import cv2
from ultralytics import YOLO

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

def parse_args():
    parser = argparse.ArgumentParser(description='YOLO零件检测脚本')
    parser.add_argument('--source', type=str, required=True, help='检测源：图片/视频路径或摄像头ID(0,1,...)')
    parser.add_argument('--model', type=str, default='runs/detect/yolov11_01_30/weights/best.pt', help='模型路径')
    parser.add_argument('--conf', type=float, default=0.5, help='置信度阈值')
    parser.add_argument('--save', action='store_true', help='保存检测结果')
    parser.add_argument('--show', action='store_true', help='显示检测结果')
    return parser.parse_args()

def main():
    args = parse_args()
    
    logger.info(f"加载模型: {args.model}")
    model = YOLO(args.model)
    
    logger.info(f"开始检测: {args.source}")
    
    try:
        source = int(args.source)
    except ValueError:
        source = args.source
    
    results = model.predict(
        source=source,
        conf=args.conf,
        save=args.save,
        show=args.show
    )
    
    logger.info("检测完成！")

if __name__ == '__main__':
    main()
