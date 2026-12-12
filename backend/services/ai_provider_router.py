import google.generativeai as genai
from openai import OpenAI
from typing import Dict, Any, List

DEFAULT_OPENROUTER_MODEL = "qwen/qwen3-next-80b-a3b-instruct:free"
DEFAULT_OPENAI_MODEL = "gpt-4o-mini"
DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"
DEFAULT_ANTHROPIC_PROXY_URL = "https://proxytokens.vercel.app"
DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-4-6"
ANTHROPIC_FALLBACK_MODELS = [
    DEFAULT_ANTHROPIC_MODEL,
    "claude-haiku-4-5",
]
OPENROUTER_FALLBACK_MODELS = [
    DEFAULT_OPENROUTER_MODEL,
    "openai/gpt-oss-120b:free",
    "openai/gpt-oss-20b:free",
    "z-ai/glm-4.5-air:free",
    "nvidia/nemotron-3-nano-30b-a3b:free",
    "minimax/minimax-m2.5:free",
]
LOCAL_NLLB_MODEL = "facebook/nllb-200-distilled-600M"
LOCAL_NLLB_BATCH_SIZE = 8
_local_nllb_tokenizer = None
_local_nllb_model = None
_local_nllb_device = None
_local_translation_cache = {}

def translate_blocks(blocks: List[Dict[str, Any]], target_language: str, provider_config: Dict[str, Any]) -> List[Dict[str, Any]]:
    if not blocks:
        return []

    provider = provider_config.get("aiProvider", "built_in")
    api_key = provider_config.get("apiKey", "")
    
    with open("debug.log", "w", encoding="utf-8") as f:
        f.write(f"Provider: {provider}\nAPI Key Length: {len(api_key)}")
    
    # Extract just the text
    texts = [block["original_text"] for block in blocks]
    
    translated_texts = []
    romaji_texts = []
    
    if provider == "local_nllb":
        translated_texts, romaji_texts = _translate_local_nllb(texts, target_language)
    elif provider == "gemini" and api_key:
        translated_texts, romaji_texts = _translate_gemini(texts, target_language, api_key, provider_config.get("model", ""))
    elif provider == "openai" and api_key:
        translated_texts, romaji_texts = _translate_openai(texts, target_language, api_key, provider_config.get("model", ""))
    elif provider == "custom" and api_key:
        translated_texts, romaji_texts = _translate_custom_openai(
            texts,
            target_language,
            api_key,
            provider_config.get("customEndpoint", ""),
            provider_config.get("model", ""),
        )
    elif provider == "openrouter" and api_key:
        translated_texts, romaji_texts = _translate_openrouter(texts, target_language, api_key, provider_config.get("model", ""))
    elif provider == "anthropic" and api_key:
        use_local_fallback = False
        try:
            translated_texts, romaji_texts = _translate_anthropic_proxy(
                texts,
                target_language,
                api_key,
                provider_config.get("model", ""),
                provider_config.get("customEndpoint", ""),
            )
        except Exception as e:
            openrouter_key = provider_config.get("openrouterApiKey", "")
            if openrouter_key:
                translated_texts, romaji_texts = _translate_openrouter(
                    texts,
                    target_language,
                    openrouter_key,
                    provider_config.get("openrouterModel", ""),
                )
            else:
                use_local_fallback = True

        if use_local_fallback:
            translated_texts, romaji_texts = _translate_local_nllb(texts, target_language)
    else:
        # Fallback to mock / built-in
        translated_texts, romaji_texts = _translate_mock(texts, target_language)
        
    # Merge back into blocks
    for i, block in enumerate(blocks):
        if i < len(translated_texts):
            block["translated_text"] = translated_texts[i]
            block["romaji"] = romaji_texts[i]
            
    return blocks

def _translate_mock(texts: List[str], target_language: str):
    # Built-in mode is only a safe fallback when an AI provider is unavailable.
    translations = texts
    romajis = ["" for _ in texts]
    return translations, romajis

def _translate_local_nllb(texts: List[str], target_language: str):
    tokenizer, model, device = _get_local_nllb()
    target_lang = _nllb_target_language(target_language)
    translations = [""] * len(texts)
    pending = []

    for index, text in enumerate(texts):
        clean_text = text.strip()
        if not clean_text:
            continue

        if _should_skip_local_translation(clean_text):
            translations[index] = ""
            continue

        cache_key = (target_language, clean_text)
        if cache_key in _local_translation_cache:
            translations[index] = _local_translation_cache[cache_key]
            continue

        pending.append((index, clean_text, cache_key))

    for start in range(0, len(pending), LOCAL_NLLB_BATCH_SIZE):
        batch = pending[start:start + LOCAL_NLLB_BATCH_SIZE]
        batch_texts = [item[1] for item in batch]

        inputs = tokenizer(batch_texts, return_tensors="pt", padding=True, truncation=True, max_length=256).to(device)
        generated = model.generate(
            **inputs,
            forced_bos_token_id=tokenizer.convert_tokens_to_ids(target_lang),
            max_new_tokens=64,
            num_beams=2,
        )
        batch_translations = tokenizer.batch_decode(generated, skip_special_tokens=True)

        for (index, _text, cache_key), translation in zip(batch, batch_translations):
            translation = translation.strip()
            translations[index] = translation
            _local_translation_cache[cache_key] = translation

    return translations, ["" for _ in texts]

def _should_skip_local_translation(text: str):
    compact = "".join(ch for ch in text if not ch.isspace())
    if len(compact) <= 1:
        return True

    # Skip punctuation-only and common OCR fragments that create visual clutter.
    if all(not ch.isalnum() for ch in compact):
        return True

    return False

def _get_local_nllb():
    global _local_nllb_tokenizer, _local_nllb_model, _local_nllb_device

    if _local_nllb_tokenizer is None or _local_nllb_model is None:
        import torch
        from transformers import AutoModelForSeq2SeqLM, AutoTokenizer

        _local_nllb_device = "cuda" if torch.cuda.is_available() else "cpu"
        print(f"Loading local NLLB translator on {_local_nllb_device}...")
        _local_nllb_tokenizer = AutoTokenizer.from_pretrained(LOCAL_NLLB_MODEL, src_lang="jpn_Jpan")
        _local_nllb_model = AutoModelForSeq2SeqLM.from_pretrained(LOCAL_NLLB_MODEL).to(_local_nllb_device)
        _local_nllb_model.eval()

    return _local_nllb_tokenizer, _local_nllb_model, _local_nllb_device

def _nllb_target_language(target_language: str):
    return {
        "ru": "rus_Cyrl",
        "en": "eng_Latn",
        "es": "spa_Latn",
        "fr": "fra_Latn",
    }.get(target_language, "rus_Cyrl")

def _translate_gemini(texts: List[str], target_language: str, api_key: str, model_name: str = ""):
    import json
    import re
    genai.configure(api_key=api_key)
    
    # Force JSON output if supported
    generation_config = genai.types.GenerationConfig(
        response_mime_type="application/json"
    )
    model = genai.GenerativeModel(model_name or DEFAULT_GEMINI_MODEL, generation_config=generation_config)
    
    prompt = f"""
    Translate the following list of Japanese manga dialogues into {target_language}.
    Also provide the Romaji reading for each line.
    Maintain the original order.
    Format your response EXACTLY as a JSON array of objects:
    [
      {{"translation": "...", "romaji": "..."}}
    ]
    
    Texts to translate:
    {json.dumps(texts, ensure_ascii=False)}
    """
    
    try:
        response = model.generate_content(prompt)
        text_content = response.text.strip()
        
        # Clean up any markdown formatting just in case response_mime_type was ignored
        if "```json" in text_content:
            match = re.search(r'```json(.*?)```', text_content, re.DOTALL)
            if match:
                text_content = match.group(1).strip()
        elif "```" in text_content:
            match = re.search(r'```(.*?)```', text_content, re.DOTALL)
            if match:
                text_content = match.group(1).strip()
                
        result = json.loads(text_content)
        translations = [item.get("translation", "") for item in result]
        romajis = [item.get("romaji", "") for item in result]
        return translations, romajis
    except Exception as e:
        print(f"Gemini API error: {e}")
        import traceback
        tb = traceback.format_exc()
        with open("gemini_error.log", "w", encoding="utf-8") as f:
            f.write(tb)
        traceback.print_exc()
        return _translate_mock(texts, target_language)

def _translate_openai(texts: List[str], target_language: str, api_key: str, model_name: str = ""):
    client = OpenAI(api_key=api_key)
    
    prompt = f"""
    Translate the following list of Japanese manga dialogues into {target_language}.
    Also provide the Romaji reading for each line.
    Format your response EXACTLY as a JSON array of objects:
    [
      {{"translation": "...", "romaji": "..."}}
    ]
    
    Texts to translate:
    {texts}
    """
    
    try:
        response = client.chat.completions.create(
            model=model_name or DEFAULT_OPENAI_MODEL,
            messages=[
                {"role": "system", "content": "You are a professional manga translator. Return only valid JSON."},
                {"role": "user", "content": prompt}
            ],
            response_format={"type": "json_object"}
        )
        import json
        result = json.loads(response.choices[0].message.content)
        # Depending on how gpt formats it, it might be inside a key
        items = result if isinstance(result, list) else result.get("data", [])
        translations = [item.get("translation", "") for item in items]
        romajis = [item.get("romaji", "") for item in items]
        return translations, romajis
    except Exception as e:
        print(f"OpenAI API error: {e}")
        return _translate_mock(texts, target_language)

def _translate_custom_openai(texts: List[str], target_language: str, api_key: str, base_url: str, model_name: str):
    if not base_url:
        raise RuntimeError("Custom OpenAI-compatible endpoint requires Base URL Endpoint.")

    client = OpenAI(api_key=api_key, base_url=base_url.rstrip("/"))
    return _translate_openai_with_client(texts, target_language, client, model_name or DEFAULT_OPENAI_MODEL, "Custom endpoint")

def _translate_openai_with_client(texts: List[str], target_language: str, client: OpenAI, model_name: str, label: str):
    import json
    import re

    prompt = f"""
Translate each Japanese manga dialogue line into {target_language}.
Also provide romaji for each original line.
Return ONLY a JSON array:
[
  {{"translation": "...", "romaji": "..."}}
]

Texts:
{json.dumps(texts, ensure_ascii=False)}
"""

    try:
        response = client.chat.completions.create(
            model=model_name,
            messages=[
                {"role": "system", "content": "You are a professional manga translator. Return only valid JSON."},
                {"role": "user", "content": prompt},
            ],
            temperature=0.2,
        )
        content = response.choices[0].message.content.strip()
        if "```" in content:
            match = re.search(r"```(?:json)?(.*?)```", content, re.DOTALL)
            if match:
                content = match.group(1).strip()

        result = json.loads(content)
        if isinstance(result, dict):
            result = result.get("data") or result.get("translations") or result.get("items") or []

        translations = [item.get("translation", "") for item in result]
        romajis = [item.get("romaji", "") for item in result]
        return translations, romajis
    except Exception as e:
        print(f"{label} API error: {e}")
        return _translate_mock(texts, target_language)

def _translate_openrouter(texts: List[str], target_language: str, api_key: str, model: str):
    import json
    import re

    client = OpenAI(
        api_key=api_key,
        base_url="https://openrouter.ai/api/v1",
        default_headers={
            "HTTP-Referer": "http://127.0.0.1:8000",
            "X-Title": "AI Manga Translator",
        },
    )
    if not model or model == "qwen/qwen-2.5-7b-instruct:free":
        model = DEFAULT_OPENROUTER_MODEL

    models_to_try = [model]
    models_to_try.extend(candidate for candidate in OPENROUTER_FALLBACK_MODELS if candidate not in models_to_try)

    prompt = f"""
Translate each Japanese manga dialogue line into {target_language}.
Also provide romaji for each original line.
Return ONLY a JSON array, no markdown, no explanation:
[
  {{"translation": "...", "romaji": "..."}}
]

Texts:
{json.dumps(texts, ensure_ascii=False)}
"""

    errors = []
    for candidate in models_to_try:
        try:
            response = client.chat.completions.create(
                model=candidate,
                messages=[
                    {"role": "system", "content": "You are a professional manga translator. Return only valid JSON."},
                    {"role": "user", "content": prompt},
                ],
                temperature=0.2,
            )

            content = response.choices[0].message.content.strip()
            if "```" in content:
                match = re.search(r"```(?:json)?(.*?)```", content, re.DOTALL)
                if match:
                    content = match.group(1).strip()

            result = json.loads(content)
            if isinstance(result, dict):
                result = result.get("data") or result.get("translations") or result.get("items") or []

            translations = [item.get("translation", "") for item in result]
            romajis = [item.get("romaji", "") for item in result]
            return translations, romajis
        except Exception as e:
            print(f"OpenRouter API error with {candidate}: {e}")
            errors.append(f"{candidate}: {e}")

    with open("openrouter_error.log", "w", encoding="utf-8") as f:
        f.write("All OpenRouter models failed:\n" + "\n\n".join(errors))
    raise RuntimeError("OpenRouter translation failed for all configured free models. Check backend/openrouter_error.log")

def _translate_anthropic_proxy(texts: List[str], target_language: str, api_key: str, model: str, base_url: str):
    import json
    import re
    import requests

    model = model or DEFAULT_ANTHROPIC_MODEL
    base_url = (base_url or DEFAULT_ANTHROPIC_PROXY_URL).rstrip("/")
    models_to_try = [model]
    models_to_try.extend(candidate for candidate in ANTHROPIC_FALLBACK_MODELS if candidate not in models_to_try)

    all_translations = []
    all_romajis = []
    errors = []

    for start in range(0, len(texts), 1):
        batch = texts[start:start + 1]
        translations, romajis, batch_errors = _translate_anthropic_proxy_batch(batch, target_language, api_key, base_url, models_to_try)
        errors.extend(batch_errors)

        if translations:
            all_translations.extend(translations)
            all_romajis.extend(romajis)
        else:
            with open("anthropic_error.log", "w", encoding="utf-8") as f:
                f.write(f"Models: {models_to_try}\nEndpoint: {base_url}\n\n" + "\n\n".join(errors))
            raise RuntimeError("Anthropic proxy translation failed. Check backend/anthropic_error.log")

    return all_translations, all_romajis

def _translate_anthropic_proxy_batch(texts: List[str], target_language: str, api_key: str, base_url: str, models_to_try: List[str]):
    import json
    import re
    import requests
    from anthropic import Anthropic

    prompt = f"""
Translate each Japanese manga dialogue line into {target_language}. Be concise.
Also provide romaji for each original line.
Maintain the original order and return ONLY this JSON array, with no surrounding text:
[
  {{"translation": "...", "romaji": "..."}}
]

Texts:
{json.dumps(texts, ensure_ascii=False)}
"""

    def parse_json_text(content: str):
        content = content.strip()
        if "```" in content:
            match = re.search(r"```(?:json)?(.*?)```", content, re.DOTALL)
            if match:
                content = match.group(1).strip()

        if not content.startswith("["):
            match = re.search(r"\[\s*\{.*?\}\s*\]", content, re.DOTALL)
            if match:
                content = match.group(0).strip()

        result = json.loads(content)
        if isinstance(result, dict):
            result = result.get("data") or result.get("translations") or result.get("items") or []

        translations = [item.get("translation", "") for item in result]
        romajis = [item.get("romaji", "") for item in result]
        return translations, romajis

    errors = []

    for candidate in models_to_try:
        try:
            client = Anthropic(
                base_url=base_url,
                api_key=api_key,
                timeout=45,
            )
            msg = client.messages.create(
                model=candidate,
                max_tokens=512,
                system="You are a manga translator. Return only valid JSON. Do not explain. Do not include reasoning.",
                messages=[{"role": "user", "content": prompt}],
            )
            content = "\n".join(getattr(part, "text", "") for part in msg.content if getattr(part, "type", "") == "text")
            if not content.strip():
                content = "\n".join(getattr(part, "text", "") or getattr(part, "thinking", "") for part in msg.content)
            translations, romajis = parse_json_text(content)
            return translations, romajis, errors
        except Exception as e:
            errors.append(f"Anthropic SDK {candidate}: {e}")

    for candidate in models_to_try:
        for path in ("/v1/messages", "/messages", "/api/messages"):
            try:
                response = requests.post(
                    f"{base_url}{path}",
                    headers={
                        "x-api-key": api_key,
                        "authorization": f"Bearer {api_key}",
                        "anthropic-version": "2023-06-01",
                        "content-type": "application/json",
                    },
                    json={
                        "model": candidate,
                        "max_tokens": 1200,
                        "messages": [{"role": "user", "content": prompt}],
                    },
                    timeout=45,
                )
                response.raise_for_status()
                if not response.text.strip():
                    raise ValueError(f"Empty response body with status {response.status_code}")
                data = response.json()
                content = "\n".join(part.get("text", "") or part.get("thinking", "") for part in data.get("content", []))
                translations, romajis = parse_json_text(content)
                return translations, romajis, errors
            except Exception as e:
                error_response = getattr(e, "response", None)
                detail = getattr(error_response, "text", "")
                status = getattr(error_response, "status_code", "")
                if error_response is None and "response" in locals():
                    detail = getattr(locals()["response"], "text", "")
                    status = getattr(locals()["response"], "status_code", "")
                errors.append(f"Anthropic {candidate} {path}: {e}\nStatus: {status}\nBody: {detail[:1000]}")

    try:
        client = OpenAI(
            api_key=api_key,
            base_url=base_url,
        )
        response = client.chat.completions.create(
            model=models_to_try[0],
            messages=[
                {"role": "system", "content": "You are a professional manga translator. Return only valid JSON."},
                {"role": "user", "content": prompt},
            ],
            temperature=0.2,
        )
        translations, romajis = parse_json_text(response.choices[0].message.content)
        return translations, romajis, errors
    except Exception as e:
        errors.append(f"OpenAI-compatible /v1/chat/completions: {e}")

    try:
        response = requests.post(
            f"{base_url}/chat/completions",
            headers={
                "authorization": f"Bearer {api_key}",
                "content-type": "application/json",
            },
            json={
                "model": models_to_try[0],
                "messages": [
                    {"role": "system", "content": "You are a professional manga translator. Return only valid JSON."},
                    {"role": "user", "content": prompt},
                ],
                "temperature": 0.2,
            },
            timeout=120,
        )
        response.raise_for_status()
        data = response.json()
        translations, romajis = parse_json_text(data["choices"][0]["message"]["content"])
        return translations, romajis, errors
    except Exception as e:
        detail = getattr(getattr(e, "response", None), "text", "")
        errors.append(f"Raw OpenAI-compatible /v1/chat/completions: {e}\n{detail}")

    print("Anthropic proxy API error: all endpoint attempts failed")
    return [], [], errors
