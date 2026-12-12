import React, { useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import './popup.css';

const Popup = () => {
  const DEFAULT_BACKEND_URL = 'http://127.0.0.1:8000';
  const [targetLang, setTargetLang] = useState('en');
  const [displayMode, setDisplayMode] = useState('translation_only');
  const [provider, setProvider] = useState('local_nllb');
  const [backendUrl, setBackendUrl] = useState(DEFAULT_BACKEND_URL);
  const [backendStatus, setBackendStatus] = useState('Checking backend...');

  useEffect(() => {
    chrome.storage.local.get(['backendUrl', 'aiProvider'], (result) => {
      const url = ((result.backendUrl as string) || DEFAULT_BACKEND_URL).replace(/\/+$/, '');
      setBackendUrl(url);
      setProvider((result.aiProvider as string) || 'local_nllb');
      checkBackend(url);
    });
  }, []);

  const handleProviderChange = (nextProvider: string) => {
    setProvider(nextProvider);
    chrome.storage.local.set({ aiProvider: nextProvider });
  };

  const checkBackend = async (url = backendUrl) => {
    setBackendStatus('Checking backend...');

    try {
      const response = await fetch(`${url}/health`);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      setBackendStatus('Backend is running');
    } catch {
      setBackendStatus('Backend is stopped. Start it from the desktop shortcut.');
    }
  };

  const handleOpenOptions = (e: React.MouseEvent) => {
    e.preventDefault();
    if (chrome.runtime.openOptionsPage) {
      chrome.runtime.openOptionsPage();
    } else {
      window.open(chrome.runtime.getURL('src/options/options.html'));
    }
  };

  const handleTranslatePage = () => {
    // We will send a message to the active tab to translate all images
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]?.id) {
        chrome.tabs.sendMessage(tabs[0].id, {
          action: "translate_page",
          targetLang,
          displayMode,
        }, (response) => {
          if (chrome.runtime.lastError) {
            console.error(chrome.runtime.lastError.message);
            return;
          }

          console.log("Page translation response:", response);
        });
      }
    });
  };

  const handleClearTranslations = () => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]?.id) {
        chrome.tabs.sendMessage(tabs[0].id, { action: "clear_translations" });
      }
    });
  };

  return (
    <div className="popup-container">
      <div className="header">
        <h1 className="header-title">AI Manga Translator</h1>
      </div>

      <div className="form-group">
        <label htmlFor="provider">Translation Method</label>
        <select
          id="provider"
          value={provider}
          onChange={(e) => handleProviderChange(e.target.value)}
        >
          <option value="local_nllb">Local Offline</option>
          <option value="openrouter">OpenRouter</option>
          <option value="anthropic">Anthropic Proxy</option>
          <option value="gemini">Gemini</option>
          <option value="openai">OpenAI</option>
          <option value="built_in">Built-in Fallback</option>
        </select>
        {provider !== 'local_nllb' && provider !== 'built_in' && (
          <span className="inline-help">Configure API key/model in Settings.</span>
        )}
      </div>

      <div className="form-group">
        <label htmlFor="targetLang">Target Language</label>
        <select 
          id="targetLang" 
          value={targetLang} 
          onChange={(e) => setTargetLang(e.target.value)}
        >
          <option value="ru">Russian</option>
          <option value="en">English</option>
          <option value="es">Spanish</option>
          <option value="fr">French</option>
        </select>
      </div>

      <div className="form-group">
        <label htmlFor="displayMode">Display Mode</label>
        <select 
          id="displayMode" 
          value={displayMode} 
          onChange={(e) => setDisplayMode(e.target.value)}
        >
          <option value="translation_only">Translation Only</option>
          <option value="romaji_translation">Romaji + Translation</option>
          <option value="original_romaji">Original + Romaji</option>
          <option value="romaji_only">Romaji Only</option>
        </select>
      </div>

      <button className="btn-primary" onClick={handleTranslatePage}>
        Translate Current Page
      </button>

      <button className="btn-secondary" onClick={handleClearTranslations}>
        Clear Translations
      </button>

      <div className="backend-card">
        <div className="backend-status">{backendStatus}</div>
        <button className="btn-secondary" onClick={() => checkBackend()}>
          Check Backend
        </button>
      </div>

      <div className="footer">
        <span className="settings-link" onClick={handleOpenOptions}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="3"></circle>
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
          </svg>
          Open Settings
        </span>
      </div>
    </div>
  );
};

const rootElement = document.getElementById('root');
if (rootElement) {
  const root = createRoot(rootElement);
  root.render(<Popup />);
}
