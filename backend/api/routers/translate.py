import time
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import Optional, List, Dict, Any
from services.ocr_service import extract_text_blocks
from services.ai_provider_router import translate_blocks

router = APIRouter()

class TranslationRequest(BaseModel):
    image: str
    source_language: str = "auto"
    target_language: str = "ru"
    mode: str = "overlay"
    quality: str = "fast"
    display_mode: str = "translation_only"
    preserve_style: bool = True
    preserve_original_text: bool = True
    return_type: str = "layers"
    provider_config: Optional[Dict[str, Any]] = None

class TranslationResponse(BaseModel):
    status: str
    source_language: str
    target_language: str
    display_mode: str
    translated_image_url: Optional[str] = None
    blocks: List[Dict[str, Any]] = []
    processing_time_ms: int

@router.post("/image/translate", response_model=TranslationResponse)
async def translate_image(req: TranslationRequest):
    start_time = time.time()
    
    try:
        # 1. Extract text and bounding boxes using OCR
        blocks = extract_text_blocks(req.image)
        
        # 2. Translate text and generate romaji using AI Provider
        provider_config = req.provider_config or {}
        translated_blocks = translate_blocks(blocks, req.target_language, provider_config)
        
        processing_time = int((time.time() - start_time) * 1000)
        
        return TranslationResponse(
            status="success",
            source_language="ja",
            target_language=req.target_language,
            display_mode=req.display_mode,
            blocks=translated_blocks,
            processing_time_ms=processing_time
        )
    except Exception as e:
        import traceback
        tb = traceback.format_exc()
        # Safe return avoiding charmap errors
        safe_tb = tb.encode("ascii", "replace").decode("ascii")
        raise HTTPException(status_code=500, detail=safe_tb)
