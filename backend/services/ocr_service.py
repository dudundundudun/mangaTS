import base64
from io import BytesIO
from PIL import Image
import numpy as np

def is_gpu_available() -> bool:
    try:
        import torch
        return torch.cuda.is_available()
    except Exception:
        return False

# Lazy load models to avoid slowing down startup
_manga_ocr_model = None
_easyocr_reader = None

def get_manga_ocr():
    global _manga_ocr_model
    if _manga_ocr_model is None:
        from manga_ocr import MangaOcr
        print(f"Initializing MangaOCR on {'GPU' if is_gpu_available() else 'CPU'}...")
        _manga_ocr_model = MangaOcr()
    return _manga_ocr_model

def get_easyocr_reader():
    global _easyocr_reader
    if _easyocr_reader is None:
        import easyocr
        use_gpu = is_gpu_available()
        print(f"Initializing EasyOCR for detection on {'GPU' if use_gpu else 'CPU'}...")
        # We only need detection, so en is fine to just find text blobs
        _easyocr_reader = easyocr.Reader(['en', 'ja'], gpu=use_gpu)
    return _easyocr_reader

import requests

def decode_image(image_data: str) -> Image.Image:
    print(f"Decoding image, starts with: {image_data[:100]}")
    
    if image_data.startswith("http://") or image_data.startswith("https://"):
        print(f"Downloading image from URL: {image_data}")
        response = requests.get(image_data, headers={'User-Agent': 'Mozilla/5.0'})
        response.raise_for_status()
        image_bytes = response.content
    elif image_data.startswith("//"):
        url = "https:" + image_data
        print(f"Downloading image from protocol-relative URL: {url}")
        response = requests.get(url, headers={'User-Agent': 'Mozilla/5.0'})
        response.raise_for_status()
        image_bytes = response.content
    elif image_data.startswith("data:"):
        image_data = image_data.split(",", 1)[1]
        # Add padding just in case
        image_data += "=" * ((4 - len(image_data) % 4) % 4)
        image_bytes = base64.b64decode(image_data)
    else:
        try:
            # Add padding just in case
            image_data += "=" * ((4 - len(image_data) % 4) % 4)
            image_bytes = base64.b64decode(image_data)
        except Exception as e:
            print(f"Failed to decode base64. Data might be an unhandled URL format: {image_data[:200]}")
            raise e
        
    return Image.open(BytesIO(image_bytes)).convert("RGB")

def extract_text_blocks(image_data: str):
    image = decode_image(image_data)
    image_np = np.array(image)
    speech_bubbles = detect_speech_bubbles(image_np)
    
    # 1. Detect text regions using EasyOCR
    reader = get_easyocr_reader()
    # detail=1 gives us bounding boxes
    results = reader.readtext(image_np)
    
    # 2. Extract text from regions using MangaOCR
    mocr = get_manga_ocr()
    blocks = []
    
    for i, (bbox, _, confidence) in enumerate(results):
        # bbox is typically [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]
        xs = [pt[0] for pt in bbox]
        ys = [pt[1] for pt in bbox]
        x1, x2 = int(min(xs)), int(max(xs))
        y1, y2 = int(min(ys)), int(max(ys))
        
        # Add padding
        pad = 5
        x1 = max(0, x1 - pad)
        y1 = max(0, y1 - pad)
        x2 = min(image.width, x2 + pad)
        y2 = min(image.height, y2 + pad)
        
        if x2 <= x1 or y2 <= y1:
            continue
            
        crop = image.crop((x1, y1, x2, y2))
        
        # Run MangaOCR on the crop
        text = mocr(crop)
        
        if text.strip():
            text_bbox = {
                "x": x1,
                "y": y1,
                "width": x2 - x1,
                "height": y2 - y1
            }
            bubble = find_bubble_for_text(text_bbox, speech_bubbles, image.width, image.height)
            block = {
                "id": f"block_{i}",
                "original_text": text,
                "bbox": text_bbox,
                "orientation": "horizontal" if (x2 - x1) > (y2 - y1) else "vertical",
                "confidence": float(confidence)
            }
            if bubble:
                block["bubble_bbox"] = bubble["bbox"]
                block["bubble_id"] = bubble["id"]
            blocks.append(block)
             
    return blocks

def detect_speech_bubbles(image_np: np.ndarray):
    try:
        import cv2
    except Exception:
        return []

    height, width = image_np.shape[:2]
    gray = cv2.cvtColor(image_np, cv2.COLOR_RGB2GRAY)

    # Speech bubbles are usually enclosed white regions. Connected components on
    # very bright pixels gives a cheap local bubble estimate without ML.
    white = cv2.inRange(gray, 245, 255)
    kernel = np.ones((5, 5), np.uint8)
    white = cv2.morphologyEx(white, cv2.MORPH_CLOSE, kernel, iterations=2)

    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(white, 8)
    bubbles = []
    image_area = width * height

    for label in range(1, num_labels):
        x, y, w, h, area = stats[label]
        if w < 35 or h < 35:
            continue
        if area < 900 or area > image_area * 0.35:
            continue

        fill_ratio = area / max(w * h, 1)
        if fill_ratio < 0.35:
            continue

        # Avoid full-panel white backgrounds; real bubbles are usually bounded
        # and not almost as large as a page panel.
        if w > width * 0.85 and h > height * 0.45:
            continue

        pad = 8
        bubbles.append({
            "id": f"bubble_{label}",
            "bbox": {
                "x": max(0, int(x - pad)),
                "y": max(0, int(y - pad)),
                "width": int(min(width, x + w + pad) - max(0, x - pad)),
                "height": int(min(height, y + h + pad) - max(0, y - pad)),
            },
            "area": int(area),
        })

    return bubbles

def find_bubble_for_text(text_bbox: dict, bubbles: list, image_width: int, image_height: int):
    cx = text_bbox["x"] + text_bbox["width"] / 2
    cy = text_bbox["y"] + text_bbox["height"] / 2
    candidates = []

    for bubble in bubbles:
        bbox = bubble["bbox"]
        if (
            bbox["x"] <= cx <= bbox["x"] + bbox["width"] and
            bbox["y"] <= cy <= bbox["y"] + bbox["height"]
        ):
            candidates.append(bubble)

    if candidates:
        return min(candidates, key=lambda item: item["bbox"]["width"] * item["bbox"]["height"])

    # Fallback: create a local placement area around the OCR text. This is still
    # better than placing every text fragment independently.
    pad_x = max(20, int(text_bbox["width"] * 0.8))
    pad_y = max(20, int(text_bbox["height"] * 0.8))
    x = max(0, text_bbox["x"] - pad_x)
    y = max(0, text_bbox["y"] - pad_y)
    x2 = min(image_width, text_bbox["x"] + text_bbox["width"] + pad_x)
    y2 = min(image_height, text_bbox["y"] + text_bbox["height"] + pad_y)

    return {
        "id": f"fallback_{text_bbox['x']}_{text_bbox['y']}",
        "bbox": {
            "x": x,
            "y": y,
            "width": x2 - x,
            "height": y2 - y,
        }
    }
