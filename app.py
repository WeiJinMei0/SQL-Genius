"""
app.py: SQL Genius 后端主程序
功能：负责路由、会话管理和核心逻辑
"""
from flask import Flask, render_template, request, jsonify, session
from flask_session import Session
from langchain_openai import ChatOpenAI
from langchain_community.utilities.sql_database import SQLDatabase
from langchain_community.agent_toolkits import create_sql_agent
from sqlalchemy import create_engine, inspect
import os
from urllib.parse import quote_plus  # 安全处理连接字符串
from dotenv import load_dotenv
import re
import sys
import patch

class SQLCapture:
    def __init__(self):
        self.sql_queries = []
        
    def write(self, text):
        if 'Invoking: `sql_db_query`' in text:
            match = re.search(r'`sql_db_query` with `({.*?})`', text)
            if match:
                import json
                query_data = json.loads(match.group(1).replace("'", '"'))
                self.sql_queries.append(query_data)
        sys.__stdout__.write(text)

# 加载.env文件环境变量配置
load_dotenv()

# 初始化应用实例
app = Flask(__name__)
# 设置加密会话数据密钥
app.secret_key = (
    os.environ.get("FLASK_SECRET_KEY")
    or os.environ.get("SECRET_KEY")  # 兼容旧变量名
    or os.urandom(24)
)
app.config.update(
    SESSION_TYPE = 'filesystem',
    SESSION_PERMANENT = False,  # 关闭浏览器即失效
    SESSION_USE_SIGNER = True,  # 签名cookie
    SESSION_KEY_PREFIX = 'flask_sess:',
    PERMANENT_SESSION_LIFETIME = 3600  # 1小时过期
)
# 会话有效期设为 1 小时（3600 秒）
# app.config["PERMANENT_SESSION_LIFETIME"] = 3600 * 24
Session(app)

# 全局配置存储
DEFAULT_DB_CONFIG = {
    'db_type': 'mysql',
    'host': os.getenv('DB_HOST', '127.0.0.1'),
    'port': '3306',
    'username': os.getenv('DB_USERNAME', 'root'),
    'password': os.getenv('DB_PASSWORD', ''),
    'database': os.getenv('DB_DATABASE') or None  # 初始不连接具体schema
}
# DEFAULT_DB_CONFIG = {
#     'db_type': 'mysql',
#     'host': None,
#     'port': '3306',
#     'username': 'root',
#     'password': None,
#     'database': None  # 初始不连接具体schema
# }

# 初始化默认配置
@app.before_request
def initialize_defaults_on_first_request():
    # 设置默认值
    session.setdefault('db_config', DEFAULT_DB_CONFIG)
    session.setdefault('openai_config', {
        'model': 'gpt-3.5-turbo',
        'api_key': (
            os.getenv("OPENAI_API_KEY")
            or os.getenv("DMX_API_KEY")  # 兼容当前.env命名
            or None
        ),
        'endpoint': os.getenv("BASE_URL")
    })
    
    # 标记初始化（防止请求循环中重复执行）
    if not hasattr(app, 'has_initialized'):
        app.has_initialized = True


def update_default_schema():
    """自动选择第一个schema"""
    try:
        engine = create_engine_without_db(session['db_config'])
        inspector = inspect(engine)
        # 过滤常见系统Schema
        system_schemas = {'information_schema', 'mysql', 'performance_schema', 'sys'}
        schemas = [s for s in inspector.get_schema_names() if s not in system_schemas]
        if schemas:
            session['db_config']['database'] = schemas[0]
    except Exception as e:
        print(f"初始化schema失败: {str(e)}")

def update_schemas(config):
    """更新schema列表并设置默认"""
    try:
        engine = create_engine_without_db(config)
        inspector = inspect(engine)
        # 过滤常见系统Schema
        system_schemas = {'information_schema', 'mysql', 'performance_schema', 'sys'}
        schemas = [s for s in inspector.get_schema_names() if s not in system_schemas]
        config['database'] = schemas[0] if schemas else None
        return True
    except Exception as e:
        print(f"Schema更新失败: {str(e)}")
        return False
    
def create_engine_without_db(config):
    """创建不指定schema的基础引擎"""
    db_type_map = {
        'mysql': 'mysql+pymysql',
        'postgresql': 'postgresql',
        'sqlserver': 'mssql+pyodbc',
        'tidb': 'mysql+pymysql'
    }
    default_ports = {
        'mysql': 3306,
        'postgresql': 5432,
        'sqlserver': 1433,
        'tidb': 4000
    }
    
    port = config['port'] or default_ports.get(config['db_type'], 3306)
    connection_str = (
        f"{db_type_map[config['db_type']]}://"
        f"{config['username']}:{quote_plus(config['password'])}@"
        f"{config['host']}:{port}/"
    )
    
    if config['db_type'] == 'sqlserver':
        connection_str += "?driver=ODBC+Driver+17+for+SQL+Server"
    
    return create_engine(connection_str)

def get_db_connection():
    """获取带schema的数据库连接"""
    config = session['db_config']
    engine = create_engine_without_db(config)
    return SQLDatabase(engine, schema=config['database'])
    
def get_llm():
    """获取配置的大模型实例"""
    config = session['openai_config']
    return ChatOpenAI(
        model=config["model"],
        temperature=0,
        api_key=config["api_key"],
        base_url=config["endpoint"],
        max_retries=0
    )

@app.route("/")
def index():
    """主入口-欢迎页"""
    return render_template("index.html")

@app.route('/api/schemas', methods=['GET'])
def get_schemas():
    """获取当前数据库的所有schema"""
    try:
        engine = create_engine_without_db(session['db_config'])
        inspector = inspect(engine)
        # 过滤常见系统Schema
        system_schemas = {'information_schema', 'mysql', 'performance_schema', 'sys'}
        schemas = [s for s in inspector.get_schema_names() if s not in system_schemas]
        return jsonify({'schemas': schemas})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/select-schema', methods=['POST'])
def select_schema():
    """选择特定schema"""
    schema = request.json.get('schema')
    if schema:
        session['db_config']['database'] = schema
        return jsonify({'status': 'success'})
    return jsonify({'error': 'Invalid schema'}), 400

@app.route('/api/query', methods=['POST'])
def handle_query():
    """处理用户查询"""
    if not session['openai_config'].get('api_key'):
        return jsonify({'error': 'OpenAI API Key is missing!You can supply your own key via Setting.'}), 400
    
    data = request.json
    try:
        llm = get_llm()
        db = get_db_connection()
        agent = create_sql_agent(llm, 
                                 db=db, 
                                 agent_type="openai-tools", 
                                 verbose=True,
                                 top_k=1000, 
                                 allow_dangerous_sql=True # 允许执行危险SQL操作
                                 )
        # 重定向输出捕获SQL
        capture = SQLCapture()
        sys.stdout = capture
        result = agent.invoke({"input": data['question']})
        # 恢复stdout
        sys.stdout = sys.__stdout__
        sql = []
        for query in capture.sql_queries:
            sql.append(query['query'])
        return jsonify({'sql': sql, 'answer': result['output']})
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/execute-sql', methods=['POST'])
def execute_sql():
    """执行SQL语句"""
    data = request.get_json()
    try:
        db = get_db_connection()
        result = db.run(data['sql'])
        return jsonify({'result': result})
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@app.route('/api/update-config', methods=['POST'])
def update_config():
    """更新配置（仅在验证通过后）"""
    config_type = request.json.get('type')
    if config_type == 'db':
        session['db_config'].update(request.json['config'])
        return jsonify({'status': 'success'})
    
    elif config_type == 'openai':
        session['openai_config'].update(request.json['config'])
    
    return jsonify({'status': 'success'})

@app.route('/api/verify-db', methods=['POST'])
def verify_db_connection():
    """验证数据库连接并返回schema列表"""
    config = request.json['config']
    try:
        engine = create_engine_without_db(config)
        engine.connect()
        inspector = inspect(engine)
        system_schemas = {'information_schema', 'mysql', 'performance_schema', 'sys'}
        schemas = [s for s in inspector.get_schema_names() if s not in system_schemas]
        if not schemas:
            return jsonify({'status': 'error', 'message': 'No available schemas'}), 400
        return jsonify({'status': 'success', 'schemas': schemas})
    except Exception as e:
        return jsonify({'status': 'error', 'message': str(e)}), 400

@app.route('/api/verify-llm', methods=['POST'])
def verify_llm():
    """验证AI模型配置"""
    config = request.json['config']
    try:
        llm = ChatOpenAI(
            model=config["model"],
            temperature=0,
            api_key=config["api_key"],
            base_url=config["endpoint"],
            max_retries=0
        )
        llm.invoke("test")  # 简单测试调用
        return jsonify({'status': 'success'})
    except Exception as e:
        return jsonify({'status': 'error', 'message': str(e)}), 400


if __name__ == '__main__':
    app.run(debug=True, port=5000)