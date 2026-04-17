let originalButtonHtml;
// 初始化函数
$(document).ready(function () {
    loadSchemas();
    initializeChatSystem();
    updateSendButtonState(); // 初始禁用按钮
    setupFormValidation();
    settingFormValidation();
});

// 统一初始化聊天系统相关功能
function initializeChatSystem() {
    // 输入框自动调整高度
    autoResizeTextarea();
    // 绑定所有事件监听
    bindChatEventListeners();
    // 初始化其他聊天相关功能
    initMessageActions();
}

// 自动调整输入高度
function autoResizeTextarea() {
    const textarea = document.getElementById('userInput');
    textarea.addEventListener('input', function () {
        this.style.height = 'auto';
        this.style.height = this.scrollHeight + 'px';
    });
}

// 初始化消息操作功能
function initMessageActions() {
    // 视图切换功能
    $('#chatHistory').on('click', '.view-switcher button', function () {
        const $parent = $(this).closest('.message');
        const view = $(this).data('view');

        $parent.find('.view-switcher button').removeClass('active');
        $(this).addClass('active');
        $parent.find('.message-content').hide();
        $parent.find(`.${view}-view`).show();
    });
}

// 统一事件绑定
function bindChatEventListeners() {
    // 消息发送相关
    $('#sendQuery')
        .off('click') // 防止重复绑定
        .on('click', handleSendMessage);

    // 键盘快捷键发送（Crtl+Enter）
    $('#userInput')
        .off('keydown')
        .on('keydown', handleKeyboardShortcut);

    // 输入框内容清空
    $('#clearInput')
        .off('click')
        .on('click', clearInput);

    // Schema刷新操作
    $('#refreshSchemas')
        .off('click')
        .on('click', loadSchemas);

    // 消息操作
    $('#chatHistory')
        .off('click', '.btn-switch')
        .on('click', '.btn-switch', handleViewSwitch)
        .off('click', '.btn-copy')
        .on('click', '.btn-copy', handleCopy)
        .off('click', '.btn-execute')
        .on('click', '.btn-execute', handleExecuteSQL);
}

// 发送消息处理
async function handleSendMessage() {
    const question = $('#userInput').val().trim();
    if (!question || $('#sendQuery').prop('disabled')) return;

    // 禁用发送按钮
    const $sendBtn = $('#sendQuery');

    try {
        $sendBtn.prop('disabled', true).addClass('processing');
        // 显示加载状态
        $sendBtn.html('<i class="fas fa-spinner fa-spin"></i><i class="fas fa-paper-plane"></i>').prop('disabled', true);

        // 激活聊天模式
        $('.main-content').addClass('chat-active');
        $('#chatHistory').show();
        $('#welcomeMessage').hide();

        // 显示用户信息
        appendMessage(question, 'user');
        // 清空输入框
        clearInput();

        const response = await $.ajax({
            url: '/api/query',
            type: 'POST',
            contentType: 'application/json', // 明确指定Content-Type
            data: JSON.stringify({ question }) // 确保数据是JSON字符串
        });
        if (response.error) {
            appendMessage(response.error, 'error');
        } else {
            appendMessage(response.answer, 'ai', response.sql);
        }
    } catch (error) {
        appendMessage(`${error.responseJSON?.error || error.message}`, 'error');
    } finally {
        $sendBtn.prop('disabled', false).html('<i class="fas fa-paper-plane"></i>');
        updateSendButtonState(); // 恢复时重新验证
    }
}

// 处理键盘快捷键
function handleKeyboardShortcut(e) {
    if (e.ctrlKey && e.key === 'Enter') {
        if (!$('#sendQuery').prop('disabled')) {
            handleSendMessage();
        }
        //e.preventDefault(); // 阻止默认换行
    }
}

// 清空输入框
function clearInput() {
    $('#userInput').val('').trigger('input');
}

// 初始化加载默认数据库服务器下的所有chema
function loadSchemas() {
    $.get('/api/schemas', async function (data) {
        if (data.error) {
            showErrorAlert('加载Schema失败: ' + data.error);
            return;
        }

        const schemas = data.schemas || [];
        if (schemas.length === 0) {
            showErrorAlert('数据库中没有可用Schema');
            return;
        }

        // 更新下拉框
        $('#schemaSelect').html(schemas.map(s =>
            `<option value="${s}">${s}</option>`
        ));

        // 默认选择第一个schema
        const firstSchema = schemas[0];
        $('#schemaSelect').val(firstSchema);

        try {
            // 自动连接第一个schema
            const response = await $.ajax({
                url: '/api/select-schema',
                type: 'POST',
                contentType: 'application/json', // 明确指定Content-Type
                data: JSON.stringify({ schema: firstSchema }) // 确保数据是JSON字符串
            });

            if (response.status === 'success') {
                console.log('已自动连接至Schema:', firstSchema);
            } else {
                showErrorAlert('自动连接失败: ' + (response.error || '未知错误'));
            }
        } catch (error) {
            showErrorAlert('自动连接失败: ' + error.responseJSON?.error);
        }
    });
}

// 视图切换处理函数
function handleViewSwitch(event) {
    const $button = $(event.currentTarget);
    const $message = $button.closest('.message');
    const view = $button.data('view');
    const $contentContainer = $message.find('.content-container');

    // 切换按钮状态
    $message.find('.btn-switch').removeClass('active');
    $button.addClass('active');

    // 切换视图显示
    $contentContainer.children().hide();
    $contentContainer.find(`.${view}-view`).show();

    // 切换执行按钮可见性
    const hasSQL = $message.find('.sql-view').length > 0;
    $message.find('.btn-execute').toggle(view === 'sql' && hasSQL);
}

// 复制处理函数
function handleCopy(event) {
    try {
        const $button = $(event.currentTarget);
        const $message = $button.closest('.message');
        const $contentContainer = $message.find('.content-container');
        const activeView = $message.find('.btn-switch.active').data('view');
        const $target = $contentContainer.find(`.${activeView}-view`);

        // 深度克隆目标视图
        const $clone = $target.clone(true);

        // 移除所有控制元素
        $clone.find('.view-switcher, .btn-switch, .message-actions, .btn-execute').remove();

        let content = '';
        if (activeView === 'result') {
            // 提取纯文本内容
            content = $clone.find('.content-text').first().text()
                .replace(/\s+/g, ' ')   // 合并多余空格
                .trim();
        } else if (activeView === 'sql') {
            // 提取格式化SQL代码
            content = $clone.find('code').first().text()
                .replace(/\n\s+/g, '\n')  // 清理缩进
                .trim();
        }

        // 执行复制操作
        navigator.clipboard.writeText(content)
            .then(() => showToast('复制成功', 'success'))
            .catch(err => {
                console.error('复制失败:', err);
                showToast('复制失败，请手动选择内容复制', 'error');
            });
    } catch (error) {
        console.error('复制过程中发生错误:', error);
        showToast('复制功能异常，请刷新页面重试', 'error');
    }
}

// SQL执行处理函数
function handleExecuteSQL(event) {
    const $button = $(event.currentTarget);
    const $message = $button.closest('.message');
    const sql = $message.find('.sql-view code').text();
    showSqlDialog(sql);
}


// 添加消息到聊天记录
function appendMessage(content, type, sql = []) {
    // 确保聊天容器可见
    $('#chatHistory').show();
    $('#welcomeMessage').hide();
    // 获取当前本地时间
    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const messageId = 'msg-' + Date.now();
    const messageHtml = `
    <div class="message ${type}-message" id="${messageId}">
        <div class="message-header">
            <div class="message-identity">
                <span class="badge ${type === 'user' ? 'bg-primary' : 'bg-secondary'}">
                    ${type === 'user' ? '您' : 'AI助手'}
                </span>
                <small class="timestamp">${timestamp}</small>
            </div>
            
            ${type === 'ai' ? `
            <div class="message-actions">
                ${sql.length > 0 ? `
                    <button class="btn btn-icon0 btn-execute" title="执行" style="display:none">
                        <i class="fas fa-play"></i>
                    </button>` : ''}
                <button class="btn btn-icon0 btn-copy" title="复制">
                    <i class="far fa-copy"></i>
                </button>
            </div>` : ''}
        </div>
        
        <div class="message-body">
            ${type === 'ai' ? `
            <div class="view-controls">
                <div class="view-switcher">
                    <button class="btn-switch active" data-view="result">Result</button>
                    ${sql.length > 0 ? `
                    <button class="btn-switch" data-view="sql">SQL</button>` : ''}
                </div>
            </div>` : ''}
            
            <div class="content-container">
                <div class="result-view">
                    <div class="content-text">${content}</div>
                </div>
                ${sql.length > 0 ? `
                <div class="sql-view">
                    <pre><code class="language-sql">${sql.join('\n')}</code></pre>
                </div>` : ''}
            </div>
        </div>
    </div>`;
    // 生成的消息HTML插入到聊天历史容器末尾
    $('#chatHistory').append(messageHtml);
    $('.main-content').addClass('chat-active');
    Prism.highlightAllUnder(document.getElementById(messageId));
    const $message = $('#' + messageId);
    const $contentContainer = $message.find('.content-container');

    // 初始隐藏SQL视图
    if (sql.length > 0) {
        $contentContainer.find('.sql-view').hide();
    }
    scrollToBottom();
}



// 将聊天历史容器滚动到最底部，确保最新消息可见
function scrollToBottom() {
    const container = document.getElementById('chatHistory');
    container.scrollTop = container.scrollHeight;
}

function updateSendButtonState() {
    const hasText = $('#userInput').val().trim().length > 0;
    $('#sendQuery').prop('disabled', !hasText);
}

function setupFormValidation() {
    validateForm;
    // 实时验证输入
    $('#connectModal input').on('input', validateForm);
    $('.db-option').on('click', validateForm);
}
function settingFormValidation() {
    $('#settingsModal input, #modelSelect').on('input change', validateSettingsForm);
    // 模态框显示时重置验证状态
    $('#settingsModal').on('show.bs.modal', function () {
        $(this).removeClass('was-validated');
    });
}
function validateForm() {
    const requiredFieldsValid = [
        $('.db-option.active').length > 0,  // 数据库类型
        $('#connName').val().trim() !== '',  // Title
        $('#dbHost').val().trim() !== '',    // Host
        $('#dbUser').val().trim() !== ''     // Username
    ].every(Boolean);

    // 设置按钮状态
    $('#confirmConnect')
        .prop('disabled', !requiredFieldsValid)
        .attr('title', requiredFieldsValid ? '' : '请完成所有必填项!');
}

function validateSettingsForm() {
    const form = document.getElementById('settingsModal');
    const inputs = form.querySelectorAll('input[required], select[required]');
    let isValid = true;

    inputs.forEach(input => {
        if (!input.value.trim()) isValid = false;
    });

    // 启用/禁用保存按钮
    $('#saveSettings').prop('disabled', !isValid);
}

// 监听模态框显示事件
$('#confirmConnect').click(async function () {
    // 获取按钮对象
    const $button = $(this);

    // 仅在第一次点击时保存原始内容
    originalButtonHtml = originalButtonHtml || $button.html();

    try {
        // 显示加载状态
        $button.html('<i class="fas fa-spinner fa-spin"></i> Connecting...').prop('disabled', true);

        /* 收集表单数据 */
        const connConfig = {
            db_type: $('.db-option.active').data('type'),
            host: $('#dbHost').val(),
            port: $('#dbPort').val(),
            username: $('#dbUser').val(),
            password: $('#dbPass').val()
        };
        // 第一步：验证数据库连接
        const verifyRes = await $.ajax({
            url: '/api/verify-db',
            method: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({ config: connConfig })
        });

        if (verifyRes.status !== 'success') {
            throw new Error(verifyRes.message || 'Database connection failed');
        }

        // 第二步：更新全局配置
        await $.ajax({
            url: '/api/update-config',
            method: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({
                type: 'db',
                config: connConfig
            })
        });

        // 第三步：选择第一个schema
        const schema = verifyRes.schemas[0];
        await $.ajax({
            url: '/api/select-schema',
            method: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({ schema })
        });

        // 更新UI
        $('#schemaSelect').html(verifyRes.schemas.map(s =>
            `<option value="${s}">${s}</option>`));
        $('#schemaSelect').val(schema);
        // 显示成功提示
        const successToast = new bootstrap.Toast(document.getElementById('successToast'));
        successToast.show();

        // 关闭模态框（延迟500ms提升体验）
        setTimeout(() => {
            $('#connectModal').modal('hide');
            $button.html(originalButtonHtml).prop('disabled', false);
        }, 1500);
    } catch (error) {
        // 显示错误提示
        const errorToast = new bootstrap.Toast(document.getElementById('errorToast'));
        errorToast.show();

        // 恢复按钮状态
        $button.html(originalButtonHtml).prop('disabled', false);

        // 保持模态框打开
        $('#connectModal').modal('handleUpdate');

        console.error('Error:', error); // 输出错误详情
    }
});

// Schema选择事件
$('#schemaSelect').change(async function () {
    try {
        const response = await $.ajax({
            url: '/api/select-schema',
            method: 'POST',
            contentType: 'application/json', // 明确指定内容类型
            data: JSON.stringify({ schema: $(this).val() }) // 转换为JSON字符串
        });
        sessionStorage.currentSchema = $(this).val();
        showSuccessToast('Schema切换成功！');
    } catch (e) {
        showErrorAlert('Schema切换失败：' + e.responseJSON.error);
    }
});

// 数据库类型切换
$('.db-option').click(function () {
    $('.db-option').removeClass('active');
    $(this).addClass('active');

    // 自动更新默认端口
    const portMap = {
        'mysql': 3306,
        'postgresql': 5432,
        'sqlserver': 1433,
        'tidb': 4000
    };
    $('#dbPort').val(portMap[$(this).data('type')]);
    validateForm();
});

// 工具函数
function showSuccessToast(message) {
    const toast = `<div class="toast align-items-center text-bg-success border-0" role="alert">
        <div class="d-flex">
            <div class="toast-body">${message}</div>
            <button type="button" class="btn-close me-2 m-auto" data-bs-dismiss="toast"></button>
        </div>
    </div>`;
    $('.toast-container').append(toast).toast({ autohide: true, delay: 3000 }).toast('show');
}

// 保存设置
$('#saveSettings').click(async function () {
    // 获取按钮对象
    const $button = $(this);

    // 仅在第一次点击时保存原始内容
    originalButtonHtml = originalButtonHtml || $button.html();
    const form = document.getElementById('settingsModal');

    const config = {
        model: $('#modelSelect').val(),
        api_key: $('#apiKey').val(),
        endpoint: $('#apiEndpoint').val()
    };

    try {
        // 显示加载状态
        $button.html('<i class="fas fa-spinner fa-spin"></i> Saving...').prop('disabled', true);

        // 验证AI配置
        const verifyRes = await $.ajax({
            url: '/api/verify-llm',
            method: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({ config })
        });

        if (verifyRes.status !== 'success') {
            throw new Error(verifyRes.message || 'API verification failed');
        }

        // 更新全局配置
        await $.ajax({
            url: '/api/update-config',
            method: 'POST',
            contentType: 'application/json',
            data: JSON.stringify({
                type: 'openai',
                config: config
            })
        });
        $('#settingsModal').modal('hide');
        const successToast = new bootstrap.Toast(document.getElementById('successToast'));
        successToast.show();
    } catch (error) {
        // 显示错误提示
        const errorToast = new bootstrap.Toast(document.getElementById('errorToast'));
        errorToast.show();

    } finally {
        $button.html(originalButtonHtml).prop('disabled', false);
    }
});

function showSqlDialog(initialSql) {
    const modalHtml = `
    <div class="modal fade" id="sqlModal">
        <div class="modal-dialog modal-lg">
            <div class="modal-content">
                <div class="modal-header">
                    <h5 class="modal-title"><i class="fas fa-database me-2"></i>执行SQL</h5>
                    <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
                </div>
                <div class="modal-body">
                    <div id="sqlAlert" class="alert alert-warning" style="display:none">
                        <i class="fas fa-exclamation-triangle me-2"></i>非SELECT语句可能修改数据！
                    </div>
                    <div class="sql-editor-container">
                        <textarea 
                            id="sqlEditor" 
                            class="form-control" 
                            rows="8" 
                            spellcheck="false"
                        >${initialSql}</textarea>
                    </div>
                    <div class="result-container mt-3"></div>
                </div>
                <div class="modal-footer">
                    <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">取消</button>
                    <button class="btn btn-primary btn-run">
                        <i class="fas fa-play me-2"></i>执行
                    </button>
                </div>
            </div>
        </div>
    </div>`;

    $('body').append(modalHtml);
    const modal = new bootstrap.Modal('#sqlModal');

    // 销毁模态框时清理资源
    $('#sqlModal').on('hidden.bs.modal', () => {
        $('#sqlModal').remove();
    });

    // 显示模态框
    modal.show();

    // 实时检测SQL类型
    const checkSQLType = () => {
        const isSelect = /^\s*select/i.test($('#sqlEditor').val());
        $('#sqlAlert').toggle(!isSelect);
    };
    $('#sqlEditor').on('input', checkSQLType).trigger('input');

    // 执行逻辑
    $('#sqlModal .btn-run').click(async function () {
        const $btn = $(this);
        $btn.prop('disabled', true).html('<i class="fas fa-spinner fa-spin"></i> 执行中...');

        try {
            const sql = $('#sqlEditor').val();
            const $result = $('#sqlModal .result-container');

            const res = await $.ajax({
                url: '/api/execute-sql',
                method: 'POST',
                contentType: 'application/json',  // 明确指定内容类型
                data: JSON.stringify({ sql })     // 确保数据是JSON格式
            });

            $result.html(`
                <div class="alert alert-success">
                    <div class="d-flex align-items-center">
                        <i class="fas fa-check-circle me-2"></i>
                        <h5 class="m-0">执行成功</h5>
                    </div>
                    <pre class="mt-2">${JSON.stringify(res.result, null, 2)}</pre>
                </div>
            `);
        } catch (e) {
            $('#sqlModal .result-container').html(`
                <div class="alert alert-danger">
                    <div class="d-flex align-items-center">
                        <i class="fas fa-times-circle me-2"></i>
                        <h5 class="m-0">执行失败</h5>
                    </div>
                    <div class="mt-2">${e.responseJSON?.error || '未知错误'}</div>
                </div>
            `);
        } finally {
            $btn.prop('disabled', false).html('<i class="fas fa-play me-2"></i> 执行');
        }
    });
}

function showErrorAlert(error) {
    let message = typeof error === 'string' ? error : error.message;

    // 过滤敏感信息
    message = message.replace(/password='[^']+'/, 'password=***');

    // 显示在页面通知区域
    $('#alerts-container').html(`
    <div class="alert alert-danger alert-dismissible fade show" role="alert">
      <i class="fas fa-exclamation-circle me-2"></i>
      ${message}
      <button type="button" class="btn-close" data-bs-dismiss="alert"></button>
    </div>
  `);

    // 同时输出到控制台
    console.error('Error:', error.stack || error);
}
function showToast(message, type = 'info') {
    const types = {
        success: { icon: 'check-circle', color: 'success' },
        error: { icon: 'exclamation-triangle', color: 'danger' },
        info: { icon: 'info-circle', color: 'info' }
    };

    const config = types[type] || types.info;
    const toastHtml = `
    <div class="toast show align-items-center text-white bg-${config.color} border-0" role="alert">
      <div class="d-flex">
        <div class="toast-body">
          <i class="fas fa-${config.icon} me-2"></i>
          ${message}
        </div>
        <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button>
      </div>
    </div>
  `;

    const $container = $('#toast-container');
    if (!$container.length) {
        $('body').append('<div id="toast-container" class="position-fixed top-0 end-0 p-3" style="z-index: 1100"></div>');
    }

    $(toastHtml).appendTo('#toast-container')
        .delay(3000)
        .fadeOut(400, function () { $(this).remove() });
}

// 重置聊天函数
function resetChat() {
    $('#chatHistory').empty().hide();
    $('#welcomeMessage').show();
    $('.main-content').removeClass('chat-active');
    scrollToBottom();
}
// 绑定重置按钮事件
$('#resetChat').click(resetChat);

// 输入监听
$('#userInput').on('input', function () {
    updateSendButtonState(); // 实时更新按钮状态

    // 继续原有自动调整高度逻辑
    this.style.height = 'auto';
    this.style.height = this.scrollHeight + 'px';
});
