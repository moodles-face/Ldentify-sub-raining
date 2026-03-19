from flask import Flask, render_template, request, jsonify, send_file, Response
from werkzeug.utils import secure_filename
import os
import cv2
import numpy as np
from datetime import datetime
import logging
import io
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import cm
from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer, Image
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
import base64

# 配置日志
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

app = Flask(__name__)
app.config['SECRET_KEY'] = os.environ.get('SECRET_KEY', 'part-sorting-system-dev-key-2026')
app.config['MAX_CONTENT_LENGTH'] = 100 * 1024 * 1024

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(BASE_DIR)

ALLOWED_EXTENSIONS = {'png', 'jpg', 'jpeg', 'mp4'}

def allowed_file(filename):
    return '.' in filename and filename.rsplit('.', 1)[1].lower() in ALLOWED_EXTENSIONS

model = None

def load_model():
    global model
    if model is not None:
        return model
    
    model_paths = [
        os.path.join(BASE_DIR, 'best.pt'),
        os.path.join(PROJECT_DIR, 'runs', 'detect', 'yolov11_01_30', 'weights', 'best.pt'),
        os.path.join(BASE_DIR, 'yolov8n.pt'),
    ]
    
    for path in model_paths:
        if os.path.exists(path):
            try:
                from ultralytics import YOLO
                model = YOLO(path)
                logger.info(f"成功加载模型: {path}")
                return model
            except Exception as e:
                logger.warning(f"加载模型失败 {path}: {e}")
                continue
    
    raise FileNotFoundError("未找到可用的模型文件，请检查模型路径")

CLASS_NAMES = {0: '轴承', 1: '螺栓', 2: '齿轮', 3: '螺母'}
CLASS_NAMES_EN = {0: 'bearing', 1: 'bolt', 2: 'gear', 3: 'nut'}

@app.route('/')
def index():
    return render_template('index.html')

@app.route('/detect_image', methods=['POST'])
def detect_image():
    try:
        if 'image' not in request.files:
            return jsonify({'error': '没有上传图片'}), 400
        
        file = request.files['image']
        if file.filename == '':
            return jsonify({'error': '文件名为空'}), 400
        
        if not allowed_file(file.filename):
            return jsonify({'error': '不支持的文件格式'}), 400
        
        confidence = float(request.form.get('confidence', 0.5))
        
        img_array = np.frombuffer(file.read(), np.uint8)
        img = cv2.imdecode(img_array, cv2.IMREAD_COLOR)
        
        if img is None:
            return jsonify({'error': '无法读取图片'}), 400
        
        model = load_model()
        results = model(img, conf=confidence)
        
        counts = {'轴承': 0, '螺栓': 0, '齿轮': 0, '螺母': 0}
        
        for result in results:
            boxes = result.boxes
            for box in boxes:
                cls = int(box.cls[0])
                class_name = CLASS_NAMES.get(cls, 'unknown')
                counts[class_name] = counts.get(class_name, 0) + 1
                
                x1, y1, x2, y2 = map(int, box.xyxy[0])
                conf = float(box.conf[0])
                
                color = (0, 255, 0)
                cv2.rectangle(img, (x1, y1), (x2, y2), color, 2)
                label = f"{CLASS_NAMES_EN.get(cls, 'unknown')} {conf:.2f}"
                cv2.putText(img, label, (x1, y1 - 10), cv2.FONT_HERSHEY_SIMPLEX, 0.5, color, 2)
        
        _, buffer = cv2.imencode('.jpg', img)
        img_base64 = base64.b64encode(buffer).decode('utf-8')
        
        return jsonify({
            'counts': counts,
            'image_url': f'data:image/jpeg;base64,{img_base64}'
        })
        
    except Exception as e:
        logger.error(f"图片检测失败: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/detect_frame', methods=['POST'])
def detect_frame():
    try:
        if 'frame' not in request.files:
            return jsonify({'error': '没有上传帧'}), 400
        
        file = request.files['frame']
        confidence = float(request.form.get('confidence', 0.5))
        line_position = request.form.get('line_position', 'top')
        
        img_array = np.frombuffer(file.read(), np.uint8)
        img = cv2.imdecode(img_array, cv2.IMREAD_COLOR)
        
        if img is None:
            return jsonify({'error': '无法读取帧'}), 400
        
        model = load_model()
        results = model(img, conf=confidence)
        
        detections = []
        for result in results:
            boxes = result.boxes
            for i, box in enumerate(boxes):
                cls = int(box.cls[0])
                x1, y1, x2, y2 = map(float, box.xyxy[0])
                conf = float(box.conf[0])
                
                detections.append({
                    'id': f"{cls}_{i}_{int(x1)}_{int(y1)}",
                    'class': CLASS_NAMES.get(cls, 'unknown'),
                    'class_en': CLASS_NAMES_EN.get(cls, 'unknown'),
                    'bbox': [x1, y1, x2, y2],
                    'conf': round(conf, 2)
                })
        
        return jsonify({'detections': detections})
        
    except Exception as e:
        logger.error(f"帧检测失败: {e}")
        return jsonify({'error': str(e)}), 500

def register_chinese_font():
    """注册中文字体"""
    font_paths = [
        'C:/Windows/Fonts/simhei.ttf',  # 黑体
        'C:/Windows/Fonts/simsun.ttc',  # 宋体
        'C:/Windows/Fonts/msyh.ttc',    # 微软雅黑
    ]
    
    for font_path in font_paths:
        if os.path.exists(font_path):
            try:
                font_name = os.path.basename(font_path).split('.')[0]
                pdfmetrics.registerFont(TTFont(font_name, font_path))
                return font_name
            except Exception as e:
                logger.warning(f"注册字体失败 {font_path}: {e}")
                continue
    
    return 'Helvetica'

@app.route('/export_pdf', methods=['POST'])
def export_pdf():
    try:
        data = request.get_json()
        records = data.get('records', [])
        
        if not records:
            return jsonify({'error': '没有选中记录'}), 400
        
        # 注册中文字体
        chinese_font = register_chinese_font()
        
        # 创建PDF
        buffer = io.BytesIO()
        doc = SimpleDocTemplate(
            buffer,
            pagesize=A4,
            rightMargin=2*cm,
            leftMargin=2*cm,
            topMargin=2*cm,
            bottomMargin=2*cm
        )
        
        # 样式
        styles = getSampleStyleSheet()
        title_style = ParagraphStyle(
            'CustomTitle',
            parent=styles['Heading1'],
            fontName=chinese_font,
            fontSize=20,
            spaceAfter=30,
            alignment=1  # 居中
        )
        
        normal_style = ParagraphStyle(
            'CustomNormal',
            parent=styles['Normal'],
            fontName=chinese_font,
            fontSize=10,
            spaceAfter=12
        )
        
        heading_style = ParagraphStyle(
            'CustomHeading',
            parent=styles['Heading2'],
            fontName=chinese_font,
            fontSize=14,
            spaceAfter=12
        )
        
        # 构建PDF内容
        elements = []
        
        # 标题
        elements.append(Paragraph("零件智能分拣系统 - 检测报告", title_style))
        elements.append(Spacer(1, 20))
        
        # 报告信息
        elements.append(Paragraph(f"报告生成时间: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}", normal_style))
        elements.append(Paragraph(f"检测记录数: {len(records)}", normal_style))
        elements.append(Spacer(1, 20))
        
        # 统计概览
        elements.append(Paragraph("一、统计概览", heading_style))
        
        total_parts = {'轴承': 0, '螺栓': 0, '齿轮': 0, '螺母': 0}
        type_count = {}
        
        for record in records:
            total_parts['轴承'] += record.get('轴承', 0)
            total_parts['螺栓'] += record.get('螺栓', 0)
            total_parts['齿轮'] += record.get('齿轮', 0)
            total_parts['螺母'] += record.get('螺母', 0)
            
            record_type = record.get('type', '未知')
            type_count[record_type] = type_count.get(record_type, 0) + 1
        
        overview_data = [
            ['统计项', '数值'],
            ['总检测次数', str(len(records))],
            ['轴承总数', str(total_parts['轴承'])],
            ['螺栓总数', str(total_parts['螺栓'])],
            ['齿轮总数', str(total_parts['齿轮'])],
            ['螺母总数', str(total_parts['螺母'])],
            ['零件总数', str(sum(total_parts.values()))]
        ]
        
        overview_table = Table(overview_data, colWidths=[8*cm, 8*cm])
        overview_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#409eff')),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.whitesmoke),
            ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
            ('FONTNAME', (0, 0), (-1, 0), chinese_font),
            ('FONTSIZE', (0, 0), (-1, 0), 12),
            ('BOTTOMPADDING', (0, 0), (-1, 0), 12),
            ('BACKGROUND', (0, 1), (-1, -1), colors.beige),
            ('GRID', (0, 0), (-1, -1), 1, colors.black),
            ('FONTNAME', (0, 1), (-1, -1), chinese_font),
            ('FONTSIZE', (0, 1), (-1, -1), 10),
        ]))
        elements.append(overview_table)
        elements.append(Spacer(1, 20))
        
        # 检测类型分布
        elements.append(Paragraph("二、检测类型分布", heading_style))
        type_data = [['检测类型', '次数']]
        for t, count in type_count.items():
            type_data.append([t, str(count)])
        
        type_table = Table(type_data, colWidths=[8*cm, 8*cm])
        type_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#67c23a')),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.whitesmoke),
            ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
            ('FONTNAME', (0, 0), (-1, 0), chinese_font),
            ('FONTSIZE', (0, 0), (-1, 0), 12),
            ('BOTTOMPADDING', (0, 0), (-1, 0), 12),
            ('BACKGROUND', (0, 1), (-1, -1), colors.beige),
            ('GRID', (0, 0), (-1, -1), 1, colors.black),
            ('FONTNAME', (0, 1), (-1, -1), chinese_font),
            ('FONTSIZE', (0, 1), (-1, -1), 10),
        ]))
        elements.append(type_table)
        elements.append(Spacer(1, 20))
        
        # 详细记录
        elements.append(Paragraph("三、详细检测记录", heading_style))
        
        detail_data = [['序号', '检测类型', '检测时间', '置信度', '轴承', '螺栓', '齿轮', '螺母']]
        for i, record in enumerate(records, 1):
            detail_data.append([
                str(i),
                record.get('type', ''),
                record.get('time', ''),
                record.get('confidence', ''),
                str(record.get('轴承', 0)),
                str(record.get('螺栓', 0)),
                str(record.get('齿轮', 0)),
                str(record.get('螺母', 0))
            ])
        
        detail_table = Table(detail_data, colWidths=[1.5*cm, 2.5*cm, 3.5*cm, 1.8*cm, 1.5*cm, 1.5*cm, 1.5*cm, 1.5*cm])
        detail_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#e6a23c')),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.whitesmoke),
            ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
            ('FONTNAME', (0, 0), (-1, 0), chinese_font),
            ('FONTSIZE', (0, 0), (-1, 0), 10),
            ('BOTTOMPADDING', (0, 0), (-1, 0), 10),
            ('BACKGROUND', (0, 1), (-1, -1), colors.beige),
            ('GRID', (0, 0), (-1, -1), 1, colors.black),
            ('FONTNAME', (0, 1), (-1, -1), chinese_font),
            ('FONTSIZE', (0, 1), (-1, -1), 8),
        ]))
        elements.append(detail_table)
        
        # 生成PDF
        doc.build(elements)
        buffer.seek(0)
        
        return send_file(
            buffer,
            mimetype='application/pdf',
            as_attachment=True,
            download_name=f'检测报告_{datetime.now().strftime("%Y%m%d_%H%M%S")}.pdf'
        )
        
    except Exception as e:
        logger.error(f"PDF导出失败: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/import_pdf', methods=['POST'])
def import_pdf():
    try:
        if 'pdf' not in request.files:
            return jsonify({'error': '没有上传PDF文件'}), 400
        
        file = request.files['pdf']
        if file.filename == '':
            return jsonify({'error': '文件名为空'}), 400
        
        if not file.filename.endswith('.pdf'):
            return jsonify({'error': '请上传PDF文件'}), 400
        
        import pdfplumber
        import re
        
        records = []
        
        with pdfplumber.open(file) as pdf:
            # 查找包含详细记录的页面
            for page in pdf.pages:
                text = page.extract_text()
                if not text:
                    continue
                
                # 查找表格数据
                tables = page.extract_tables()
                
                for table in tables:
                    if not table or len(table) < 2:
                        continue
                    
                    # 检查是否是详细记录表格
                    header = table[0]
                    if '序号' in header or '检测类型' in header:
                        # 解析数据行
                        for row in table[1:]:
                            if len(row) >= 8:
                                try:
                                    # 提取数据
                                    record = {
                                        'type': row[1] if row[1] else '导入记录',
                                        'time': row[2] if row[2] else datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
                                        'confidence': row[3] if row[3] else '0.50',
                                        '轴承': int(row[4]) if row[4] and row[4].isdigit() else 0,
                                        '螺栓': int(row[5]) if row[5] and row[5].isdigit() else 0,
                                        '齿轮': int(row[6]) if row[6] and row[6].isdigit() else 0,
                                        '螺母': int(row[7]) if row[7] and row[7].isdigit() else 0
                                    }
                                    records.append(record)
                                except (ValueError, IndexError):
                                    continue
        
        if not records:
            # 尝试从文本中解析
            file.seek(0)
            with pdfplumber.open(file) as pdf:
                all_text = ""
                for page in pdf.pages:
                    text = page.extract_text()
                    if text:
                        all_text += text + "\n"
                
                # 尝试匹配记录模式
                lines = all_text.split('\n')
                for line in lines:
                    # 匹配类似 "图片检测 2026-03-13 08:30:00 0.50 2 5 3 4" 的模式
                    match = re.search(r'(\S+检测)\s+(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})\s+(\d+\.?\d*)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)', line)
                    if match:
                        record = {
                            'type': match.group(1),
                            'time': match.group(2),
                            'confidence': match.group(3),
                            '轴承': int(match.group(4)),
                            '螺栓': int(match.group(5)),
                            '齿轮': int(match.group(6)),
                            '螺母': int(match.group(7))
                        }
                        records.append(record)
        
        return jsonify({
            'records': records,
            'count': len(records)
        })
        
    except Exception as e:
        logger.error(f"PDF导入失败: {e}")
        return jsonify({'error': str(e)}), 500

if __name__ == '__main__':
    try:
        load_model()
        logger.info("模型加载完成，启动Flask服务器...")
    except Exception as e:
        logger.warning(f"模型加载失败: {e}")
        logger.warning("服务器将在首次请求时尝试加载模型")
    
    app.run(host='0.0.0.0', port=5000, debug=True)
