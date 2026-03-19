const PartDetectionApp = (function() {
    const CONFIG = {
        DETECTION_INTERVAL: 150,
        MAX_TRACKED_OBJECTS: 500,
        LINE_MARGIN: 5,
        FRAME_SKIP: 3,
        STORAGE_KEY: 'part_detection_history'
    };

    // 从localStorage加载历史记录
    function loadHistoryFromStorage() {
        try {
            const stored = localStorage.getItem(CONFIG.STORAGE_KEY);
            if (stored) {
                return JSON.parse(stored);
            }
        } catch (e) {
            console.error('加载历史记录失败:', e);
        }
        return [];
    }

    // 保存历史记录到localStorage
    function saveHistoryToStorage(records) {
        try {
            localStorage.setItem(CONFIG.STORAGE_KEY, JSON.stringify(records));
        } catch (e) {
            console.error('保存历史记录失败:', e);
        }
    }

    let state = {
        currentCounts: { '轴承': 0, '螺栓': 0, '齿轮': 0, '螺母': 0 },
        historyRecords: loadHistoryFromStorage(),
        confidence: 0.5,
        videoLinePosition: 'top',
        cameraLinePosition: 'top',
        activeTab: 'image-panel',
        isDetecting: false
    };

    let trackedObjects = {
        video: new Set(),
        camera: new Set()
    };

    let frameCount = { video: 0, camera: 0 };
    let lastDetectionTime = { video: 0, camera: 0 };
    let videoDetectionInterval = null;
    let cameraStream = null;
    let videoCanvasCtx = null;
    let cameraCanvasCtx = null;

    // ECharts实例
    let pieChart = null;
    let barChart = null;
    let lineChart = null;

    function init() {
        initConfidenceSlider();
        initTabSwitching();
        initImageUpload();
        initVideoUpload();
        initCameraControls();
        initHistoryControls();
        initLinePositionButtons();
        initCanvasOverlays();
        state.activeTab = 'image-panel';
        
        // 页面加载时恢复历史记录到表格
        restoreHistoryToTable();
        
        // 延迟初始化图表，确保DOM完全渲染
        setTimeout(() => {
            initCharts();
        }, 200);
    }

    // 将存储的历史记录恢复到表格
    function restoreHistoryToTable() {
        const tbody = document.getElementById('history-body');
        tbody.innerHTML = ''; // 清空现有内容
        
        // 确保所有记录的 ID 都是整数
        state.historyRecords = state.historyRecords.map(record => ({
            ...record,
            id: parseInt(record.id),
            '轴承': parseInt(record['轴承']) || 0,
            '螺栓': parseInt(record['螺栓']) || 0,
            '齿轮': parseInt(record['齿轮']) || 0,
            '螺母': parseInt(record['螺母']) || 0
        }));
        
        state.historyRecords.forEach(record => {
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td><input type="checkbox" data-id="${record.id}"></td>
                <td>${record.type}</td>
                <td>${record.time}</td>
                <td>${record.confidence}</td>
                <td>${record['轴承']}</td>
                <td>${record['螺栓']}</td>
                <td>${record['齿轮']}</td>
                <td>${record['螺母']}</td>
            `;
            tbody.appendChild(tr);
        });
    }

    function initConfidenceSlider() {
        const slider = document.getElementById('confidence');
        const valueDisplay = document.getElementById('confidence-value');
        
        slider.addEventListener('input', function() {
            state.confidence = parseFloat(this.value);
            valueDisplay.textContent = state.confidence.toFixed(2);
        });
    }

    function initTabSwitching() {
        const tabBtns = document.querySelectorAll('.tab-btn');
        tabBtns.forEach(btn => {
            btn.addEventListener('click', function() {
                stopActiveDetection();
                
                tabBtns.forEach(b => b.classList.remove('active'));
                document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
                this.classList.add('active');
                
                const panelId = this.getAttribute('data-panel');
                state.activeTab = panelId;
                document.getElementById(panelId).classList.add('active');
                
                // 如果切换到统计面板，更新图表
                if (panelId === 'stats-panel') {
                    // 延迟执行，确保容器已显示
                    setTimeout(() => {
                        resizeCharts();
                        updateCharts();
                        updateStatsOverview();
                    }, 100);
                }
                
                clearPanelContent(panelId);
            });
        });
    }

    function initImageUpload() {
        document.getElementById('image-upload').addEventListener('change', handleImageUpload);
    }

    function initVideoUpload() {
        document.getElementById('video-upload').addEventListener('change', handleVideoUpload);
        document.getElementById('stop-video').addEventListener('click', function() {
            stopVideoDetection();
            addHistoryRecord('视频检测');
        });
    }

    function initCameraControls() {
        document.getElementById('start-camera').addEventListener('click', startCamera);
        document.getElementById('stop-camera').addEventListener('click', function() {
            stopCamera();
            addHistoryRecord('摄像头检测');
        });
    }

    function initHistoryControls() {
        document.getElementById('select-all').addEventListener('change', function() {
            const checkboxes = document.querySelectorAll('#history-body input[type="checkbox"]');
            checkboxes.forEach(cb => cb.checked = this.checked);
            // 如果当前在统计面板，更新显示
            if (state.activeTab === 'stats-panel') {
                updateCharts();
                updateStatsOverview();
            }
        });
        document.getElementById('export-pdf').addEventListener('click', exportPDF);
        document.getElementById('import-pdf').addEventListener('click', () => {
            document.getElementById('pdf-import-input').click();
        });
        document.getElementById('pdf-import-input').addEventListener('change', importPDF);
        document.getElementById('delete-history').addEventListener('click', deleteHistory);
        document.getElementById('rename-record').addEventListener('click', showRenameModal);
        
        // 重命名模态框事件
        document.getElementById('confirm-rename').addEventListener('click', confirmRename);
        document.getElementById('cancel-rename').addEventListener('click', hideRenameModal);
        
        // 统计筛选事件
        document.getElementById('show-selected-only').addEventListener('change', function() {
            updateCharts();
            updateStatsOverview();
            updateStatsInfo();
        });
        
        // 历史记录表格复选框变化事件
        document.getElementById('history-body').addEventListener('change', function(e) {
            if (e.target.type === 'checkbox' && state.activeTab === 'stats-panel') {
                updateCharts();
                updateStatsOverview();
                updateStatsInfo();
            }
        });
    }
    
    function updateStatsInfo() {
        const showSelectedOnly = document.getElementById('show-selected-only').checked;
        const selectedCount = document.querySelectorAll('#history-body input[type="checkbox"]:checked').length;
        const totalCount = state.historyRecords.length;
        
        const infoText = document.getElementById('stats-info-text');
        if (showSelectedOnly) {
            infoText.textContent = `当前显示: ${selectedCount} 条选中记录 / 共 ${totalCount} 条`;
        } else {
            infoText.textContent = `当前显示: 全部 ${totalCount} 条记录`;
        }
    }
    
    function showRenameModal() {
        const checkboxes = document.querySelectorAll('#history-body input[type="checkbox"]:checked');
        if (checkboxes.length !== 1) {
            showToast('请选中一条记录进行重命名', 'error');
            return;
        }
        
        const recordId = parseInt(checkboxes[0].dataset.id);
        const record = state.historyRecords.find(r => r.id === recordId);
        
        document.getElementById('rename-input').value = record.type;
        document.getElementById('rename-modal').style.display = 'flex';
    }
    
    function hideRenameModal() {
        document.getElementById('rename-modal').style.display = 'none';
    }
    
    function confirmRename() {
        const newName = document.getElementById('rename-input').value.trim();
        if (!newName) {
            showToast('名称不能为空', 'error');
            return;
        }
        
        const checkboxes = document.querySelectorAll('#history-body input[type="checkbox"]:checked');
        const recordId = parseInt(checkboxes[0].dataset.id);
        
        // 更新记录
        const record = state.historyRecords.find(r => r.id === recordId);
        if (record) {
            record.type = newName;
            saveHistoryToStorage(state.historyRecords);
            
            // 更新表格显示
            restoreHistoryToTable();
            
            // 如果在统计面板，更新图表
            if (state.activeTab === 'stats-panel') {
                updateCharts();
                updateStatsOverview();
            }
            
            showToast('重命名成功', 'success');
        }
        
        hideRenameModal();
    }
    
    async function importPDF(e) {
        const file = e.target.files[0];
        if (!file) return;
        
        showLoading();
        
        const formData = new FormData();
        formData.append('pdf', file);
        
        try {
            const response = await fetch('/import_pdf', {
                method: 'POST',
                body: formData
            });
            
            const result = await response.json();
            
            if (result.error) {
                showToast(result.error, 'error');
                return;
            }
            
            if (result.records && result.records.length > 0) {
                // 添加导入的记录
                result.records.forEach((record, index) => {
                    record.id = Date.now() + index; // 生成整数ID
                    state.historyRecords.push(record);
                });
                
                saveHistoryToStorage(state.historyRecords);
                restoreHistoryToTable();
                
                showToast(`成功导入 ${result.records.length} 条记录`, 'success');
                
                // 如果在统计面板，更新图表
                if (state.activeTab === 'stats-panel') {
                    updateCharts();
                    updateStatsOverview();
                    updateStatsInfo();
                }
            } else {
                showToast('PDF中没有找到可导入的记录', 'error');
            }
        } catch (error) {
            console.error('PDF导入失败:', error);
            showToast('PDF导入失败，请重试', 'error');
        } finally {
            hideLoading();
            e.target.value = ''; // 清空文件输入
        }
    }
    
    function getFilteredRecords() {
        const showSelectedOnly = document.getElementById('show-selected-only').checked;
        
        if (!showSelectedOnly) {
            return state.historyRecords;
        }
        
        const selectedIds = Array.from(document.querySelectorAll('#history-body input[type="checkbox"]:checked'))
            .map(cb => parseInt(cb.dataset.id));
        
        return state.historyRecords.filter(r => selectedIds.includes(r.id));
    }

    function initLinePositionButtons() {
        document.querySelectorAll('#video-panel .line-btn').forEach(btn => {
            btn.addEventListener('click', function() {
                document.querySelectorAll('#video-panel .line-btn').forEach(b => b.classList.remove('active'));
                this.classList.add('active');
                state.videoLinePosition = this.getAttribute('data-position');
            });
        });

        document.querySelectorAll('#camera-panel .line-btn').forEach(btn => {
            btn.addEventListener('click', function() {
                document.querySelectorAll('#camera-panel .line-btn').forEach(b => b.classList.remove('active'));
                this.classList.add('active');
                state.cameraLinePosition = this.getAttribute('data-position');
            });
        });
    }

    function initCanvasOverlays() {
        const videoPreview = document.getElementById('video-preview');
        const videoCanvas = document.createElement('canvas');
        videoCanvas.style.cssText = 'position:absolute;top:0;left:0;z-index:5;pointer-events:none;';
        videoPreview.parentElement.appendChild(videoCanvas);
        videoCanvasCtx = videoCanvas.getContext('2d');

        const cameraPreview = document.getElementById('camera-preview');
        const cameraCanvas = document.createElement('canvas');
        cameraCanvas.style.cssText = 'position:absolute;top:0;left:0;z-index:5;pointer-events:none;';
        cameraPreview.parentElement.appendChild(cameraCanvas);
        cameraCanvasCtx = cameraCanvas.getContext('2d');
    }

    function initCharts() {
        // 初始化饼图
        pieChart = echarts.init(document.getElementById('pie-chart'));
        
        // 初始化柱状图
        barChart = echarts.init(document.getElementById('bar-chart'));
        
        // 初始化折线图
        lineChart = echarts.init(document.getElementById('line-chart'));

        // 窗口大小改变时重绘图表
        window.addEventListener('resize', function() {
            resizeCharts();
        });
    }

    function resizeCharts() {
        if (pieChart) pieChart.resize();
        if (barChart) barChart.resize();
        if (lineChart) lineChart.resize();
    }

    function updateStatsOverview() {
        const records = getFilteredRecords();
        const totalDetections = records.length;
        const totalParts = records.reduce((sum, record) => {
            return sum + record['轴承'] + record['螺栓'] + record['齿轮'] + record['螺母'];
        }, 0);
        const avgConfidence = totalDetections > 0 
            ? (records.reduce((sum, r) => sum + parseFloat(r.confidence), 0) / totalDetections).toFixed(2)
            : '0.00';

        document.getElementById('total-detections').textContent = totalDetections;
        document.getElementById('total-parts').textContent = totalParts;
        document.getElementById('avg-confidence').textContent = avgConfidence;
    }

    function updateCharts() {
        const records = getFilteredRecords();
        
        if (records.length === 0) {
            // 显示空数据提示
            const emptyOption = {
                title: { text: '暂无数据', left: 'center', top: 'center', textStyle: { color: '#999' } }
            };
            pieChart.setOption(emptyOption, true);
            barChart.setOption(emptyOption, true);
            lineChart.setOption(emptyOption, true);
            return;
        }

        // 统计各类零件总数
        const partTotals = {
            '轴承': records.reduce((sum, r) => sum + r['轴承'], 0),
            '螺栓': records.reduce((sum, r) => sum + r['螺栓'], 0),
            '齿轮': records.reduce((sum, r) => sum + r['齿轮'], 0),
            '螺母': records.reduce((sum, r) => sum + r['螺母'], 0)
        };

        // 更新饼图
        const pieOption = {
            tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
            legend: { orient: 'vertical', left: 'left' },
            series: [{
                type: 'pie',
                radius: ['40%', '70%'],
                avoidLabelOverlap: false,
                itemStyle: { borderRadius: 10, borderColor: '#fff', borderWidth: 2 },
                label: { show: true, formatter: '{b}\n{c}个' },
                data: [
                    { value: partTotals['轴承'], name: '轴承', itemStyle: { color: '#5470c6' } },
                    { value: partTotals['螺栓'], name: '螺栓', itemStyle: { color: '#91cc75' } },
                    { value: partTotals['齿轮'], name: '齿轮', itemStyle: { color: '#fac858' } },
                    { value: partTotals['螺母'], name: '螺母', itemStyle: { color: '#ee6666' } }
                ]
            }]
        };
        pieChart.setOption(pieOption, true);

        // 更新柱状图 - 按检测类型统计
        const typeStats = {};
        records.forEach(r => {
            const type = r.type;
            if (!typeStats[type]) {
                typeStats[type] = { '轴承': 0, '螺栓': 0, '齿轮': 0, '螺母': 0 };
            }
            typeStats[type]['轴承'] += r['轴承'];
            typeStats[type]['螺栓'] += r['螺栓'];
            typeStats[type]['齿轮'] += r['齿轮'];
            typeStats[type]['螺母'] += r['螺母'];
        });

        const types = Object.keys(typeStats);
        const barOption = {
            tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
            legend: { data: ['轴承', '螺栓', '齿轮', '螺母'] },
            xAxis: { type: 'category', data: types },
            yAxis: { type: 'value', name: '数量' },
            series: [
                { name: '轴承', type: 'bar', data: types.map(t => typeStats[t]['轴承']), itemStyle: { color: '#5470c6' } },
                { name: '螺栓', type: 'bar', data: types.map(t => typeStats[t]['螺栓']), itemStyle: { color: '#91cc75' } },
                { name: '齿轮', type: 'bar', data: types.map(t => typeStats[t]['齿轮']), itemStyle: { color: '#fac858' } },
                { name: '螺母', type: 'bar', data: types.map(t => typeStats[t]['螺母']), itemStyle: { color: '#ee6666' } }
            ]
        };
        barChart.setOption(barOption, true);

        // 更新折线图 - 时间趋势
        const timeData = records.slice(-20).map(r => r.time.split(' ')[1]); // 只显示时间
        const lineOption = {
            tooltip: { trigger: 'axis' },
            legend: { data: ['轴承', '螺栓', '齿轮', '螺母'] },
            xAxis: { type: 'category', data: timeData, axisLabel: { rotate: 45 } },
            yAxis: { type: 'value', name: '数量' },
            series: [
                { name: '轴承', type: 'line', data: records.slice(-20).map(r => r['轴承']), smooth: true, itemStyle: { color: '#5470c6' } },
                { name: '螺栓', type: 'line', data: records.slice(-20).map(r => r['螺栓']), smooth: true, itemStyle: { color: '#91cc75' } },
                { name: '齿轮', type: 'line', data: records.slice(-20).map(r => r['齿轮']), smooth: true, itemStyle: { color: '#fac858' } },
                { name: '螺母', type: 'line', data: records.slice(-20).map(r => r['螺母']), smooth: true, itemStyle: { color: '#ee6666' } }
            ]
        };
        lineChart.setOption(lineOption, true);
    }

    function stopActiveDetection() {
        switch(state.activeTab) {
            case 'video-panel':
                stopVideoDetection();
                addHistoryRecord('视频检测');
                break;
            case 'camera-panel':
                stopCamera();
                addHistoryRecord('摄像头检测');
                break;
            case 'image-panel':
                resetCounts();
                break;
        }
    }

    function clearPanelContent(panelId) {
        switch(panelId) {
            case 'image-panel':
                document.getElementById('image-preview').src = '';
                document.getElementById('image-preview').style.display = 'none';
                document.getElementById('image-upload').value = '';
                break;
            case 'video-panel':
                const videoPreview = document.getElementById('video-preview');
                videoPreview.src = '';
                videoPreview.style.display = 'none';
                videoPreview.pause();
                document.getElementById('video-upload').value = '';
                document.getElementById('stop-video').style.display = 'none';
                clearCanvas(videoCanvasCtx);
                break;
            case 'camera-panel':
                const cameraPreview = document.getElementById('camera-preview');
                cameraPreview.srcObject = null;
                cameraPreview.style.display = 'none';
                document.getElementById('start-camera').style.display = 'inline-block';
                document.getElementById('stop-camera').style.display = 'none';
                clearCanvas(cameraCanvasCtx);
                break;
        }
        if (panelId !== 'stats-panel') {
            resetCounts();
        }
    }

    function clearCanvas(ctx) {
        if (ctx && ctx.canvas) {
            ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
        }
    }

    function resetCounts() {
        state.currentCounts = { '轴承': 0, '螺栓': 0, '齿轮': 0, '螺母': 0 };
        trackedObjects.video.clear();
        trackedObjects.camera.clear();
        frameCount = { video: 0, camera: 0 };
        updateCountDisplay();
    }

    function updateCountDisplay() {
        document.getElementById('bearing-count').textContent = state.currentCounts['轴承'];
        document.getElementById('bolt-count').textContent = state.currentCounts['螺栓'];
        document.getElementById('gear-count').textContent = state.currentCounts['齿轮'];
        document.getElementById('nut-count').textContent = state.currentCounts['螺母'];
    }

    function addHistoryRecord(type) {
        const total = Object.values(state.currentCounts).reduce((a, b) => a + b, 0);
        if (total === 0 && type !== '图片检测') return;

        const record = {
            id: Date.now(),
            type: type,
            time: new Date().toLocaleString(),
            confidence: state.confidence.toFixed(2),
            ...state.currentCounts
        };
        state.historyRecords.push(record);
        
        // 保存到localStorage
        saveHistoryToStorage(state.historyRecords);

        const tbody = document.getElementById('history-body');
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td><input type="checkbox" data-id="${record.id}"></td>
            <td>${record.type}</td>
            <td>${record.time}</td>
            <td>${record.confidence}</td>
            <td>${record['轴承']}</td>
            <td>${record['螺栓']}</td>
            <td>${record['齿轮']}</td>
            <td>${record['螺母']}</td>
        `;
        tbody.appendChild(tr);

        // 如果当前在统计面板，实时更新图表
        if (state.activeTab === 'stats-panel') {
            updateCharts();
            updateStatsOverview();
        }
    }

    function isTouchingLine(bbox, linePosition, containerWidth, containerHeight) {
        const [x1, y1, x2, y2] = bbox;
        const centerX = (x1 + x2) / 2;
        const centerY = (y1 + y2) / 2;
        const margin = CONFIG.LINE_MARGIN;

        switch(linePosition) {
            case 'top':
                return centerY <= (containerHeight * 0.05) + margin;
            case 'bottom':
                return centerY >= (containerHeight * 0.95) - margin;
            case 'left':
                return centerX <= (containerWidth * 0.05) + margin;
            case 'right':
                return centerX >= (containerWidth * 0.95) - margin;
            default:
                return false;
        }
    }

    function cleanupTrackedObjects(type) {
        const set = trackedObjects[type];
        if (set.size > CONFIG.MAX_TRACKED_OBJECTS) {
            const arr = Array.from(set);
            trackedObjects[type] = new Set(arr.slice(-Math.floor(CONFIG.MAX_TRACKED_OBJECTS / 2)));
        }
    }

    function drawLine(ctx, position, width, height) {
        ctx.strokeStyle = 'red';
        ctx.lineWidth = 2;
        
        if (position === 'top' || position === 'bottom') {
            const y = position === 'top' ? height * 0.05 : height * 0.95;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(width, y);
            ctx.stroke();
        } else {
            const x = position === 'left' ? width * 0.05 : width * 0.95;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, height);
            ctx.stroke();
        }
    }

    function drawDetections(ctx, detections) {
        detections.forEach(det => {
            const [x1, y1, x2, y2] = det.bbox;
            ctx.strokeStyle = 'green';
            ctx.lineWidth = 2;
            ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
            ctx.fillStyle = 'green';
            ctx.font = '12px Microsoft YaHei';
            ctx.fillText(`${det.class_en} ${det.conf}`, x1, y1 - 5);
        });
    }

    async function handleImageUpload(e) {
        const file = e.target.files[0];
        if (!file) return;

        resetCounts();
        showLoading();

        const preview = document.getElementById('image-preview');
        preview.src = URL.createObjectURL(file);
        preview.style.display = 'block';

        const formData = new FormData();
        formData.append('image', file);
        formData.append('confidence', state.confidence);

        try {
            const response = await fetch('/detect_image', {
                method: 'POST',
                body: formData
            });
            const result = await response.json();

            if (result.error) {
                showToast(result.error, 'error');
                return;
            }

            state.currentCounts = result.counts;
            updateCountDisplay();
            addHistoryRecord('图片检测');

            if (result.image_url) {
                preview.src = result.image_url;
            }
        } catch (error) {
            console.error('图片检测失败:', error);
            showToast('图片检测失败，请重试', 'error');
        } finally {
            hideLoading();
        }
    }

    function handleVideoUpload(e) {
        const file = e.target.files[0];
        if (!file) return;

        resetCounts();

        const preview = document.getElementById('video-preview');
        preview.src = URL.createObjectURL(file);
        preview.style.display = 'block';
        document.getElementById('stop-video').style.display = 'inline-block';

        stopVideoDetection();

        preview.addEventListener('loadedmetadata', () => {
            const canvas = videoCanvasCtx.canvas;
            canvas.width = preview.videoWidth;
            canvas.height = preview.videoHeight;
            canvas.style.width = `${preview.offsetWidth}px`;
            canvas.style.height = `${preview.offsetHeight}px`;
        });

        preview.addEventListener('ended', function() {
            stopVideoDetection();
            addHistoryRecord('视频检测');
        });

        preview.addEventListener('play', () => {
            state.isDetecting = true;
            processVideoFrame();
        });

        preview.play();
    }

    async function processVideoFrame() {
        const preview = document.getElementById('video-preview');
        if (preview.paused || preview.ended || !state.isDetecting) return;

        const now = Date.now();
        if (now - lastDetectionTime.video < CONFIG.DETECTION_INTERVAL) {
            requestAnimationFrame(processVideoFrame);
            return;
        }
        lastDetectionTime.video = now;

        const canvas = videoCanvasCtx.canvas;
        const ctx = videoCanvasCtx;

        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(preview, 0, 0, canvas.width, canvas.height);
        drawLine(ctx, state.videoLinePosition, canvas.width, canvas.height);

        canvas.toBlob(async (blob) => {
            if (!state.isDetecting) return;

            const formData = new FormData();
            formData.append('frame', blob);
            formData.append('confidence', state.confidence);
            formData.append('line_position', state.videoLinePosition);

            try {
                const response = await fetch('/detect_frame', { method: 'POST', body: formData });
                const result = await response.json();

                if (result.detections) {
                    result.detections.forEach(det => {
                        const objId = det.id;
                        const className = det.class;

                        if (!trackedObjects.video.has(objId) && 
                            isTouchingLine(det.bbox, state.videoLinePosition, canvas.width, canvas.height)) {
                            trackedObjects.video.add(objId);
                            state.currentCounts[className] += 1;
                        }
                    });
                    
                    drawDetections(ctx, result.detections);
                    updateCountDisplay();
                    cleanupTrackedObjects('video');
                }
            } catch (error) {
                console.error('视频帧检测失败:', error);
            }

            requestAnimationFrame(processVideoFrame);
        }, 'image/jpeg', 0.8);
    }

    function stopVideoDetection() {
        state.isDetecting = false;
        if (videoDetectionInterval) {
            clearInterval(videoDetectionInterval);
            videoDetectionInterval = null;
        }

        const preview = document.getElementById('video-preview');
        preview.pause();
        document.getElementById('stop-video').style.display = 'none';
        clearCanvas(videoCanvasCtx);
    }

    async function startCamera() {
        resetCounts();

        try {
            cameraStream = await navigator.mediaDevices.getUserMedia({
                video: {
                    width: { ideal: 640 },
                    height: { ideal: 480 },
                    facingMode: 'environment'
                }
            });

            const preview = document.getElementById('camera-preview');
            preview.srcObject = cameraStream;
            preview.style.display = 'block';

            preview.addEventListener('loadedmetadata', () => {
                const canvas = cameraCanvasCtx.canvas;
                canvas.width = preview.videoWidth || 640;
                canvas.height = preview.videoHeight || 480;
                canvas.style.width = `${preview.offsetWidth}px`;
                canvas.style.height = `${preview.offsetHeight}px`;
            });

            document.getElementById('start-camera').style.display = 'none';
            document.getElementById('stop-camera').style.display = 'inline-block';

            preview.addEventListener('play', () => {
                state.isDetecting = true;
                processCameraFrame();
            });

        } catch (error) {
            console.error('摄像头启动失败:', error);
            showToast('摄像头启动失败，请检查权限', 'error');
        }
    }

    async function processCameraFrame() {
        const preview = document.getElementById('camera-preview');
        if (!cameraStream || !state.isDetecting) return;

        const now = Date.now();
        if (now - lastDetectionTime.camera < CONFIG.DETECTION_INTERVAL) {
            requestAnimationFrame(processCameraFrame);
            return;
        }
        lastDetectionTime.camera = now;

        const canvas = cameraCanvasCtx.canvas;
        const ctx = cameraCanvasCtx;

        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(preview, 0, 0, canvas.width, canvas.height);
        drawLine(ctx, state.cameraLinePosition, canvas.width, canvas.height);

        canvas.toBlob(async (blob) => {
            if (!state.isDetecting) return;

            const formData = new FormData();
            formData.append('frame', blob);
            formData.append('confidence', state.confidence);
            formData.append('line_position', state.cameraLinePosition);

            try {
                const response = await fetch('/detect_frame', { method: 'POST', body: formData });
                const result = await response.json();

                if (result.detections) {
                    result.detections.forEach(det => {
                        const objId = det.id;
                        const className = det.class;

                        if (!trackedObjects.camera.has(objId) && 
                            isTouchingLine(det.bbox, state.cameraLinePosition, canvas.width, canvas.height)) {
                            trackedObjects.camera.add(objId);
                            state.currentCounts[className] += 1;
                        }
                    });
                    
                    drawDetections(ctx, result.detections);
                    updateCountDisplay();
                    cleanupTrackedObjects('camera');
                }
            } catch (error) {
                console.error('摄像头帧检测失败:', error);
            }

            requestAnimationFrame(processCameraFrame);
        }, 'image/jpeg', 0.8);
    }

    function stopCamera() {
        state.isDetecting = false;
        
        if (cameraStream) {
            cameraStream.getTracks().forEach(track => track.stop());
            cameraStream = null;
        }

        const preview = document.getElementById('camera-preview');
        preview.srcObject = null;
        preview.style.display = 'none';
        
        document.getElementById('start-camera').style.display = 'inline-block';
        document.getElementById('stop-camera').style.display = 'none';
        
        clearCanvas(cameraCanvasCtx);
    }

    async function exportPDF() {
        const checkboxes = document.querySelectorAll('#history-body input[type="checkbox"]:checked');
        if (checkboxes.length === 0) {
            showToast('请先选择要导出的记录', 'error');
            return;
        }

        showLoading();

        const selectedIds = Array.from(checkboxes).map(cb => parseInt(cb.dataset.id));
        const selectedRecords = state.historyRecords.filter(r => selectedIds.includes(r.id));

        try {
            const response = await fetch('/export_pdf', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ records: selectedRecords })
            });

            if (!response.ok) {
                throw new Error('PDF生成失败');
            }

            const blob = await response.blob();
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `检测报告_${new Date().toLocaleDateString()}.pdf`;
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            document.body.removeChild(a);

            showToast('PDF报告导出成功', 'success');
        } catch (error) {
            console.error('PDF导出失败:', error);
            showToast('PDF导出失败，请重试', 'error');
        } finally {
            hideLoading();
        }
    }

    function deleteHistory() {
        const checkboxes = document.querySelectorAll('#history-body input[type="checkbox"]:checked');
        if (checkboxes.length === 0) {
            showToast('请先选择要删除的记录', 'error');
            return;
        }

        const selectedIds = Array.from(checkboxes).map(cb => parseInt(cb.dataset.id));
        state.historyRecords = state.historyRecords.filter(r => !selectedIds.includes(r.id));
        
        // 保存到localStorage
        saveHistoryToStorage(state.historyRecords);

        checkboxes.forEach(cb => {
            cb.closest('tr').remove();
        });

        document.getElementById('select-all').checked = false;
        
        // 更新图表
        if (state.activeTab === 'stats-panel') {
            updateCharts();
            updateStatsOverview();
        }
        
        showToast('删除成功', 'success');
    }

    function showLoading() {
        const overlay = document.getElementById('loading-overlay');
        if (overlay) overlay.style.display = 'flex';
    }

    function hideLoading() {
        const overlay = document.getElementById('loading-overlay');
        if (overlay) overlay.style.display = 'none';
    }

    function showToast(message, type = 'info') {
        let container = document.getElementById('toast-container');
        if (!container) {
            container = document.createElement('div');
            container.id = 'toast-container';
            container.style.cssText = 'position:fixed;top:20px;right:20px;z-index:9999;';
            document.body.appendChild(container);
        }

        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.textContent = message;
        toast.style.cssText = `
            padding: 12px 20px;
            margin-bottom: 10px;
            border-radius: 5px;
            color: white;
            animation: slideIn 0.3s ease;
            background: ${type === 'error' ? '#f56c6c' : type === 'success' ? '#67c23a' : '#409eff'};
        `;

        container.appendChild(toast);

        setTimeout(() => {
            toast.style.animation = 'slideOut 0.3s ease';
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }

    return { init };
})();

document.addEventListener('DOMContentLoaded', PartDetectionApp.init);
