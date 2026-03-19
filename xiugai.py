import os
import shutil
from pathlib import Path
import datetime

def convert_dataset_structure(source_path):
    """
    将数据集从原有结构转换为YOLOv11标准结构
    """
    source_dir = Path(source_path)

    if not source_dir.exists():
        print(f"错误：源目录 {source_path} 不存在")
        return False

    subsets = ['train', 'val', 'test']

    images_dir = source_dir / 'images'
    labels_dir = source_dir / 'labels'

    try:
        for subset in subsets:
            (images_dir / subset).mkdir(parents=True, exist_ok=True)
            (labels_dir / subset).mkdir(parents=True, exist_ok=True)

        for subset in subsets:
            subset_dir = source_dir / subset

            if not subset_dir.exists():
                print(f"警告：{subset} 目录不存在，跳过")
                continue

            source_images = subset_dir / 'images'
            if source_images.exists():
                for image_file in source_images.iterdir():
                    if image_file.is_file():
                        shutil.move(str(image_file), str(images_dir / subset / image_file.name))
                        print(f"移动图片: {image_file.name} -> images/{subset}/")
                source_images.rmdir()
            else:
                print(f"警告：{subset}/images 目录不存在")

            source_labels = subset_dir / 'labels'
            if source_labels.exists():
                for label_file in source_labels.iterdir():
                    if label_file.is_file():
                        shutil.move(str(label_file), str(labels_dir / subset / label_file.name))
                        print(f"移动标签: {label_file.name} -> labels/{subset}/")
                source_labels.rmdir()
            else:
                print(f"警告：{subset}/labels 目录不存在")

            if subset_dir.exists() and not any(subset_dir.iterdir()):
                subset_dir.rmdir()

        print("数据集结构转换完成！")
        return True

    except Exception as e:
        print(f"转换过程中出现错误: {e}")
        return False


def create_data_yaml(dataset_path, class_names, nc=None):
    """
    创建YOLOv11需要的data.yaml配置文件
    """
    if nc is None:
        nc = len(class_names)

    current_time = datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S')

    yaml_content = f"""# YOLOv11 数据集配置文件
# 自动生成于 {current_time}

path: ./Mechanical
train: images/train
val: images/val
test: images/test

nc: {nc}
names: {class_names}
"""

    yaml_path = Path(dataset_path) / 'mech_parts.yaml'
    with open(yaml_path, 'w', encoding='utf-8') as f:
        f.write(yaml_content)

    print(f"data.yaml 配置文件已创建: {yaml_path}")
    return yaml_path


def verify_dataset_structure(dataset_path):
    """
    验证数据集结构是否正确
    """
    dataset_dir = Path(dataset_path)

    print("验证数据集结构...")

    required_dirs = [
        'images/train', 'images/val', 'images/test',
        'labels/train', 'labels/val', 'labels/test'
    ]

    for dir_path in required_dirs:
        if not (dataset_dir / dir_path).exists():
            print(f"缺失目录: {dir_path}")
            return False
        else:
            print(f"目录存在: {dir_path}")

    subsets = ['train', 'val', 'test']
    for subset in subsets:
        images_count = len(list((dataset_dir / 'images' / subset).glob('*.*')))
        labels_count = len(list((dataset_dir / 'labels' / subset).glob('*.txt')))

        print(f"{subset}集 - 图片: {images_count}张, 标签: {labels_count}个")

        if images_count == 0:
            print(f"警告: {subset}集没有图片文件")
        if labels_count == 0:
            print(f"警告: {subset}集没有标签文件")
        if images_count != labels_count:
            print(f"警告: {subset}集图片和标签数量不匹配")

    print("数据集验证完成！")
    return True


if __name__ == "__main__":
    dataset_path = r"D:\Ldentify sub-raining\Mechanical"

    print("开始转换数据集结构...")
    success = convert_dataset_structure(dataset_path)

    if success:
        verify_dataset_structure(dataset_path)

        class_names = ['Bearing', 'Bolt', 'Gear', 'Nut']
        create_data_yaml(dataset_path, class_names)

        print("\n" + "=" * 50)
        print("数据集准备完成！")
        print("现在你可以使用以下路径进行YOLOv11训练:")
        print(f"data: {os.path.join(dataset_path, 'mech_parts.yaml')}")
        print("=" * 50)
    else:
        print("数据集转换失败，请检查错误信息")
