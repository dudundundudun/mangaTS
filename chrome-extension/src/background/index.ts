console.log("AI Manga Translator: Background Service Worker initialized");

const DEFAULT_BACKEND_URL = "http://127.0.0.1:8000";

function normalizeBackendUrl(url?: string) {
  return (url || DEFAULT_BACKEND_URL).trim().replace(/\/+$/, "");
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "translate_image") {
    console.log("Translation requested.");
    
    // Fetch provider and backend settings
    chrome.storage.local.get(['aiProvider', 'apiKey', 'customEndpoint', 'model', 'backendUrl'], async (settings) => {
      try {
        let base64data = message.imageBase64;
        const backendUrl = normalizeBackendUrl(settings.backendUrl as string | undefined);
        
        if (!base64data && message.imageUrl) {
          // Fetch the image from the browser context to bypass backend CORS/Auth issues
          const imgResponse = await fetch(message.imageUrl);
          const imgBlob = await imgResponse.blob();
          
          // Convert blob to base64
          base64data = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.readAsDataURL(imgBlob);
            reader.onloadend = () => resolve(reader.result as string);
          });
        }
        
        if (!base64data) {
          throw new Error("No image data provided.");
        }
        
        let response: Response;
        try {
          response = await fetch(`${backendUrl}/api/v1/image/translate`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              image: base64data,
              target_language: message.targetLang || "en",
              display_mode: message.displayMode || "translation_only",
              provider_config: {
                aiProvider: settings.aiProvider || "local_nllb",
                apiKey: settings.apiKey || "",
                customEndpoint: settings.customEndpoint || "",
                model: settings.model || ""
              }
            })
          });
        } catch (error) {
          throw new Error(`Cannot connect to translator backend at ${backendUrl}. Start the FastAPI backend and check the Backend URL in extension settings.`);
        }
        
        if (!response.ok) {
          let details = "";
          try {
            const body = await response.json();
            details = body?.detail ? `: ${body.detail}` : "";
          } catch {
            // Ignore non-JSON error responses.
          }
          throw new Error(`Backend returned HTTP ${response.status}${details}`);
        }
        
        const data = await response.json();
        sendResponse(data);
      } catch (error: any) {
        console.error("Translation API / Fetch error:", error);
        sendResponse({ status: "error", message: error.message });
      }
    });

    return true; // Keep the message channel open for async response
  }
});
