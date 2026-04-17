# patch.py
from __future__ import annotations
from typing import Optional, Dict, Any
import logging

# 配置日志
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

def safe_add_usage(lhs: Optional[Dict], rhs: Optional[Dict]) -> Dict[str, int]:
    """安全合并两个usage字典，处理OpenAI与LangChain字段名差异"""
    def get_token(d: Optional[Dict], keys: list[str]) -> int:
        if not d:
            return 0
        for key in keys:
            value = d.get(key)
            if isinstance(value, int):
                return value
        return 0

    # 兼容两种字段命名方式
    lhs_input = get_token(lhs, ["input_tokens", "prompt_tokens"])
    lhs_output = get_token(lhs, ["output_tokens", "completion_tokens"])
    lhs_total = get_token(lhs, ["total_tokens"])

    rhs_input = get_token(rhs, ["input_tokens", "prompt_tokens"])
    rhs_output = get_token(rhs, ["output_tokens", "completion_tokens"])
    rhs_total = get_token(rhs, ["total_tokens"])

    return {
        "input_tokens": lhs_input + rhs_input,
        "output_tokens": lhs_output + rhs_output,
        "total_tokens": lhs_total + rhs_total,
    }

def safe_create_usage_metadata(oai_token_usage: Dict[str, Any]) -> Dict[str, int]:
    """将OpenAI的token使用格式转换为LangChain需要的格式"""
    try:
        input_tokens = oai_token_usage.get("prompt_tokens", 0) or 0
        output_tokens = oai_token_usage.get("completion_tokens", 0) or 0
        total_tokens = oai_token_usage.get("total_tokens", 0) or 0
        
        # 如果total无效则重新计算
        if not isinstance(total_tokens, int) or total_tokens <= 0:
            total_tokens = input_tokens + output_tokens
            logger.warning(f"Recalculated total_tokens: {total_tokens}")

        return {
            "input_tokens": input_tokens,
            "output_tokens": output_tokens,
            "total_tokens": total_tokens,
        }
    except Exception as e:
        logger.error(f"Error processing usage metadata: {str(e)}")
        return {"input_tokens": 0, "output_tokens": 0, "total_tokens": 0}

def apply_patch():
    """应用补丁的统一入口"""
    try:
        # 打补丁到langchain_core
        import langchain_core.messages.ai as ai_messages
        ai_messages.add_usage = safe_add_usage
        logger.info("Successfully patched langchain_core.messages.ai.add_usage")

        # 打补丁到langchain_openai
        import langchain_openai.chat_models.base as openai_base
        openai_base._create_usage_metadata = safe_create_usage_metadata
        logger.info("Successfully patched langchain_openai.chat_models.base._create_usage_metadata")

    except ImportError as e:
        logger.error(f"Import error during patching: {str(e)}")
    except AttributeError as e:
        logger.error(f"Attribute error during patching: {str(e)}")

# 自动应用补丁
apply_patch()