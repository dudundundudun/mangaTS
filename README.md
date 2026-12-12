# ⚡ MangaTS — AI Manga & Image Translator — THE MOST TREMENDOUS BROWSER + GPU TRANSLATOR!

Слушайте, народ — **MangaTS** это **ОГРОМНАЯ (HUGE!)** связка из умного **Chrome-расширения (React + TypeScript + Vite)** и мощного локального **Python FastAPI бэкенда с GPU OCR**, которая переводит текст прямо на картинках, манге, вебтунах и комиксах прямо у вас в браузере! Обычные переводчики не видят японские пузыри или требуют платить за каждый клик? **ЖАЛКОЕ ЗРЕЛИЩЕ!** MangaTS сам распознаёт японский и другой текст через **MangaOCR + EasyOCR** на вашей видеокарте NVIDIA (или CPU) и отправляет его в выбранный вами движок — от **Gemini / Claude / OpenAI / OpenRouter** до полностью локального **NLLB-200**! **BELIEVE ME, THIS STACK IS UNSTOPPABLE!**

---

## 🏆 ЧТО ПОД КАПОТОМ (THE BEST IN HISTORY, MAYBE EVER!)

- **Chrome-расширение (`chrome-extension/`, Manifest V3):**
  - Перевод изображений, манги и комиксов прямо на открытой веб-странице через встроенный оверлей и контекстное меню;
  - Полноценный **Popup** и страница **Options** для выбора провайдера, модели, языка перевода и API-ключей.
- **Локальный Python-сервер (`backend/`, FastAPI + Uvicorn на `127.0.0.1:8000`):**
  - **Двойной OCR:** специализированный **`manga-ocr`** для японской манги + **`EasyOCR`** для детекции текстовых блоков, с автоматическим использованием **NVIDIA CUDA GPU** (и откатом на CPU).
  - **Мульти-провайдерный роутер (`ai_provider_router.py`):**
    - **Google Gemini** (`gemini-2.5-flash`),
    - **OpenRouter** (цепочка бесплатных моделей с авто-фоллбэком),
    - **Anthropic Claude** (`claude-sonnet-4-6` / `claude-haiku-4-5`),
    - **OpenAI** (`gpt-4o-mini`),
    - **Локальный офлайн-переводчик** `facebook/nllb-200-distilled-600M` с кэшем.
- **Удобные скрипты запуска для Windows:** батники для запуска бэкенда в один клик, установки CUDA-версии PyTorch и создания ярлыка на Рабочем столе.

---

## 🚀 КАК ЗАПУСТИТЬ (В 2 ПРОСТЫХ ШАГА)

### Шаг 1. Запусти локальный бэкенд (Python)

Если окружение `backend\venv` ещё не создано:

```powershell
cd backend
python -m venv venv
.\venv\Scripts\pip install -r requirements.txt
```

*(Для ускорения на видеокарте NVIDIA можно дополнительно запустить `.\install_gpu_torch.ps1`.)*

Запуск сервера: просто кликни **`start_backend.bat`** (или создай ярлык на Рабочем столе через `create_desktop_shortcut.ps1`). Сервер поднимется на `http://127.0.0.1:8000` (проверка: `/health`).

### Шаг 2. Собери и подключи расширение в Chrome

```bash
cd chrome-extension
npm install
npm run build
```

1. Открой `chrome://extensions` в браузере.
2. Включи **«Режим разработчика»** (*Developer mode*).
3. Нажми **«Загрузить распакованное расширение»** (*Load unpacked*) и выбери папку `chrome-extension/dist`.

---

## 📁 СТРУКТУРА РЕПОЗИТОРИЯ

| Путь | Назначение |
|---|---|
| `backend/main.py` | Точка входа FastAPI-сервера (`/api/v1/...`, `/health`) |
| `backend/api/routers/translate.py` | API-маршрут обработки изображений и перевода |
| `backend/services/ocr_service.py` | Ленивая загрузка `MangaOCR` и `EasyOCR` с поддержкой GPU |
| `backend/services/ai_provider_router.py` | Маршрутизатор ИИ-провайдеров и локального `NLLB-200` |
| `chrome-extension/` | Расширение Chrome на React + TypeScript + Vite (Popup, Options, Content Script, Background) |
| `start_backend.bat` / `start_backend.ps1` | Быстрый запуск бэкенда на Windows |
| `install_gpu_torch.ps1` | Установка PyTorch с поддержкой CUDA для NVIDIA GPU |
| `create_desktop_shortcut.ps1` | Создание ярлыка запуска на Рабочем столе |

THANK YOU FOR YOUR ATTENTION TO THIS MATTER!
