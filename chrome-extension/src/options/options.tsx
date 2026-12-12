import React, { useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import './options.css';

const Options = () => {
  const DEFAULT_BACKEND_URL = 'http://127.0.0.1:8000';
  const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';
  const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
  const DEFAULT_OPENROUTER_MODEL = 'qwen/qwen3-next-80b-a3b-instruct:free';
  const DEFAULT_ANTHROPIC_MODEL = 'claude-sonnet-4-6';
  const DEFAULT_ANTHROPIC_ENDPOINT = 'https://proxytokens.vercel.app';
  const [provider, setProvider] = useState('local_nllb');
  const [apiKey, setApiKey] = useState('');
  const [customEndpoint, setCustomEndpoint] = useState('');
  const [model, setModel] = useState(DEFAULT_OPENROUTER_MODEL);
  const [backendUrl, setBackendUrl] = useState(DEFAULT_BACKEND_URL);
  const [status, setStatus] = useState<{type: 'success' | 'error' | '', message: string}>({ type: '', message: '' });

  const modelOptions: Record<string, string[]> = {
    openai: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
    gemini: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-1.5-flash', 'gemini-1.5-pro'],
    openrouter: [
      DEFAULT_OPENROUTER_MODEL,
      'openai/gpt-oss-120b:free',
      'openai/gpt-oss-20b:free',
      'z-ai/glm-4.5-air:free',
      'nvidia/nemotron-3-nano-30b-a3b:free',
      'minimax/minimax-m2.5:free',
    ],
    anthropic: ['claude-sonnet-4-6', 'claude-haiku-4-5', 'claude-opus-4-7'],
    custom: ['gpt-4o-mini', 'gpt-4o', 'llama-3.1-8b-instruct', 'qwen2.5-7b-instruct'],
  };

  const getDefaultModel = (providerName: string) => {
    if (providerName === 'openai') return DEFAULT_OPENAI_MODEL;
    if (providerName === 'gemini') return DEFAULT_GEMINI_MODEL;
    if (providerName === 'anthropic') return DEFAULT_ANTHROPIC_MODEL;
    if (providerName === 'openrouter') return DEFAULT_OPENROUTER_MODEL;
    return modelOptions[providerName]?.[0] || '';
  };

  // Load saved settings
  useEffect(() => {
    chrome.storage.local.get(['aiProvider', 'apiKey', 'customEndpoint', 'model', 'backendUrl'], (result) => {
      if (result.aiProvider) setProvider(result.aiProvider as string);
      if (result.apiKey) setApiKey(result.apiKey as string);
      if (result.customEndpoint) setCustomEndpoint(result.customEndpoint as string);
      if (result.model) setModel(result.model as string);
      else if (result.aiProvider) setModel(getDefaultModel(result.aiProvider as string));
      if (result.backendUrl) setBackendUrl(result.backendUrl as string);
    });
  }, []);

  const normalizeBackendUrl = (url: string) => (url || DEFAULT_BACKEND_URL).trim().replace(/\/+$/, '');

  const handleSave = () => {
    chrome.storage.local.set({
      aiProvider: provider,
      apiKey: apiKey,
      customEndpoint: customEndpoint,
      model: model.trim() || getDefaultModel(provider),
      backendUrl: normalizeBackendUrl(backendUrl)
    }, () => {
      setStatus({ type: 'success', message: 'Settings saved successfully!' });
      setTimeout(() => setStatus({ type: '', message: '' }), 3000);
    });
  };

  const handleTestConnection = async () => {
    if (provider !== 'built_in' && provider !== 'local_nllb' && !apiKey) {
      setStatus({ type: 'error', message: 'Please enter an API key.' });
      return;
    }
    
    const url = normalizeBackendUrl(backendUrl);
    setStatus({ type: 'success', message: `Testing backend at ${url}...` });

    try {
      const response = await fetch(`${url}/health`);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      setBackendUrl(url);
      setStatus({ type: 'success', message: 'Backend connection successful!' });
    } catch (error: any) {
      setStatus({ type: 'error', message: `Cannot connect to backend at ${url}. Start backend with uvicorn and try again. ${error.message}` });
    }
  };

  return (
    <div className="options-container">
      <div className="header">
        <h1>AI Manga Translator</h1>
        <p>Configure your translation preferences and AI providers.</p>
      </div>

      <div className="card">
        <h2 className="card-title">AI Provider Settings</h2>
        
        <div className="form-group">
          <label htmlFor="provider">Select Provider</label>
          <select 
            id="provider" 
            value={provider} 
            onChange={(e) => {
              const nextProvider = e.target.value;
              setProvider(nextProvider);

              setModel(getDefaultModel(nextProvider));
              if (nextProvider === 'anthropic') {
                if (!customEndpoint) setCustomEndpoint(DEFAULT_ANTHROPIC_ENDPOINT);
              }
            }}
          >
            <option value="built_in">Built-in Provider (Free)</option>
            <option value="local_nllb">Local Offline Translator</option>
            <option value="openai">OpenAI API</option>
            <option value="gemini">Google Gemini API</option>
            <option value="openrouter">OpenRouter Free Models</option>
            <option value="anthropic">Anthropic Claude Proxy</option>
            <option value="custom">Custom OpenAI-Compatible Endpoint</option>
          </select>
          <span className="help-text">
            Choose which AI model to use for translation and Romaji generation.
          </span>
        </div>

        {provider !== 'built_in' && provider !== 'local_nllb' && (
          <div className="form-group">
            <label htmlFor="apiKey">API Key</label>
            <input 
              type="password" 
              id="apiKey" 
              value={apiKey} 
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={`Enter your ${provider} API key`}
            />
            <span className="help-text">
              Your key is stored securely in your browser's local storage and is only sent to the translator backend for processing.
            </span>
          </div>
        )}

        {provider === 'local_nllb' && (
          <div className="form-group">
            <span className="help-text">
              Uses a local NLLB model on your PC. No API key is required. The first run downloads the model and can take a while.
            </span>
          </div>
        )}

        {(provider === 'custom' || provider === 'anthropic') && (
          <div className="form-group">
            <label htmlFor="customEndpoint">Base URL Endpoint</label>
            <input 
              type="text" 
              id="customEndpoint" 
              value={customEndpoint} 
              onChange={(e) => setCustomEndpoint(e.target.value)}
              placeholder={provider === 'anthropic' ? DEFAULT_ANTHROPIC_ENDPOINT : 'e.g., https://api.together.xyz/v1'}
            />
          </div>
        )}

        {modelOptions[provider] && (
          <div className="form-group">
            <label htmlFor="model">Model</label>
            <select id="model" value={model} onChange={(e) => setModel(e.target.value)}>
              {modelOptions[provider].map((modelName) => (
                <option key={modelName} value={modelName}>{modelName}</option>
              ))}
            </select>
            <span className="help-text">
              Select which model this provider should use. For custom endpoints, choose the closest compatible model name.
            </span>
          </div>
        )}

        {status.message && (
          <div className={`status-message ${status.type}`}>
            {status.message}
          </div>
        )}

        <div className="btn-container">
          <button className="btn btn-secondary" onClick={handleTestConnection}>
            Test Connection
          </button>
          <button className="btn btn-primary" onClick={handleSave}>
            Save Settings
          </button>
        </div>
      </div>
      
      <div className="card">
        <h2 className="card-title">Backend Configuration</h2>
        <div className="form-group">
          <label htmlFor="backendUrl">Local Backend URL</label>
          <input 
            type="text" 
            id="backendUrl" 
            value={backendUrl}
            onChange={(e) => setBackendUrl(e.target.value)}
            placeholder={DEFAULT_BACKEND_URL}
          />
          <span className="help-text">
            The extension sends images to this local FastAPI backend.
          </span>
        </div>
      </div>
    </div>
  );
};

const rootElement = document.getElementById('root');
if (rootElement) {
  const root = createRoot(rootElement);
  root.render(<Options />);
}
