import React from 'react';
import { createRoot } from 'react-dom/client';

console.log("AI Manga Translator: Content script loaded");

type TranslateOptions = {
  targetLang?: string;
  displayMode?: string;
};

const translatedImages = new WeakMap<HTMLImageElement, string>();
const overlayRegistry = new Map<string, { img: HTMLImageElement; src: string; pageX: number; pageY: number }>();

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.action === "clear_translations") {
    clearTranslationOverlays();
    sendResponse({ status: "success" });
    return;
  }

  if (message.action !== "translate_page") {
    return;
  }

  translateVisibleImages({
    targetLang: message.targetLang,
    displayMode: message.displayMode,
  }).then((result) => sendResponse(result));

  return true;
});

// Simple hover button injection logic
document.addEventListener("mouseover", (event) => {
  const target = event.target as HTMLElement;
  if (target.tagName === "IMG") {
    // Only inject if not already injected
    if (!target.parentElement?.querySelector(".manga-translator-hover-btn")) {
      injectHoverButton(target as HTMLImageElement);
    }
  }
});

const imageObserver = new MutationObserver((mutations) => {
  for (const mutation of mutations) {
    if (mutation.type === "attributes" && mutation.attributeName === "src" && mutation.target instanceof HTMLImageElement) {
      clearTranslationOverlays(mutation.target);
    }

    mutation.removedNodes.forEach((node) => {
      if (node instanceof HTMLImageElement) {
        clearTranslationOverlays(node);
      } else if (node instanceof HTMLElement) {
        node.querySelectorAll("img").forEach((img) => clearTranslationOverlays(img as HTMLImageElement));
      }
    });
  }
});

imageObserver.observe(document.documentElement, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ["src"],
});

setInterval(cleanupStaleTranslationOverlays, 1000);
window.addEventListener("popstate", () => clearTranslationOverlays());

const originalPushState = history.pushState;
history.pushState = function (...args) {
  clearTranslationOverlays();
  return originalPushState.apply(this, args);
};

const originalReplaceState = history.replaceState;
history.replaceState = function (...args) {
  clearTranslationOverlays();
  return originalReplaceState.apply(this, args);
};

function injectHoverButton(img: HTMLImageElement) {
  // Create a wrapper if necessary, or just position absolute over the image
  // For MVP, we will inject a small button at the top-right corner of the image
  
  const btn = document.createElement("button");
  btn.innerText = "Translate";
  btn.className = "manga-translator-hover-btn";
  btn.style.position = "absolute";
  btn.style.zIndex = "9999";
  btn.style.padding = "4px 8px";
  btn.style.backgroundColor = "#4f46e5";
  btn.style.color = "white";
  btn.style.border = "none";
  btn.style.borderRadius = "4px";
  btn.style.cursor = "pointer";
  btn.style.fontSize = "12px";
  
  // Position the button based on the image's current layout
  const rect = img.getBoundingClientRect();
  btn.style.top = `${rect.top + window.scrollY + 5}px`;
  btn.style.left = `${rect.left + window.scrollX + rect.width - 70}px`;

  btn.onclick = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    
    // Change button state to indicate loading
    const originalText = btn.innerText;
    btn.innerText = "Translating...";
    btn.style.opacity = "0.7";
    btn.disabled = true;
    const progress = showTranslationProgress("Translating image...", 0, 1);

    try {
      const response = await translateImage(img, {});
      console.log("Translation response:", response);
      
      // Restore button state
      btn.innerText = originalText;
      btn.style.opacity = "1";
      btn.disabled = false;
      progress.remove();

      if (response && response.status === "success" && response.blocks) {
        renderTranslationOverlay(img, response.blocks, response.display_mode || "translation_only");
      } else {
        alert("Translation failed or returned empty. Error: " + (response?.message || "Unknown error"));
      }
    } catch (err: any) {
      btn.innerText = originalText;
      btn.style.opacity = "1";
      btn.disabled = false;
      progress.remove();
      alert("Error extracting image: " + err.message);
    }
  };

  document.body.appendChild(btn);

  // Remove the button when the mouse leaves the image
  const removeBtn = () => {
    if (btn.parentNode) {
      btn.parentNode.removeChild(btn);
    }
    img.removeEventListener("mouseleave", removeBtn);
  };
  
  img.addEventListener("mouseleave", (e) => {
    // Check if moving to the button itself
    if (e.relatedTarget !== btn) {
      removeBtn();
    }
  });
}

async function translateVisibleImages(options: TranslateOptions) {
  clearTranslationOverlays();

  const images = Array.from(document.images).filter((img) => {
    const rect = img.getBoundingClientRect();
    return img.src && rect.width >= 80 && rect.height >= 80;
  });

  let translated = 0;
  const errors: string[] = [];
  const progress = showTranslationProgress("Preparing images...", 0, images.length);

  for (const [index, img] of images.entries()) {
    progress.update(`Translating image ${index + 1} of ${images.length}...`, index, images.length);

    try {
      const response = await translateImage(img, options);
      if (response?.status === "success" && response.blocks) {
        renderTranslationOverlay(img, response.blocks, response.display_mode || options.displayMode || "translation_only");
        translated += 1;
      } else {
        errors.push(response?.message || `Failed to translate ${img.src}`);
      }
    } catch (error: any) {
      errors.push(error.message || `Failed to translate ${img.src}`);
    }

    progress.update(`Translated ${index + 1} of ${images.length}`, index + 1, images.length);
  }

  setTimeout(() => progress.remove(), 1200);
  return { status: errors.length ? "partial" : "success", translated, total: images.length, errors };
}

async function translateImage(img: HTMLImageElement, options: TranslateOptions): Promise<any> {
  const payload: any = {
    action: "translate_image",
    targetLang: options.targetLang || "en",
    displayMode: options.displayMode || "translation_only",
  };
  
  // If it's a blob or data URL, fetch it in the page context where it's valid.
  if (img.src.startsWith("blob:") || img.src.startsWith("data:")) {
    const res = await fetch(img.src);
    const blob = await res.blob();
    const base64 = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.readAsDataURL(blob);
    });
    payload.imageBase64 = base64;
  } else {
    payload.imageUrl = img.src;
  }

  return chrome.runtime.sendMessage(payload);
}

function renderTranslationOverlay(img: HTMLImageElement, blocks: any[], displayMode = "translation_only") {
  const rect = img.getBoundingClientRect();
  const overlayId = getImageOverlayId(img);
  clearTranslationOverlays(img);
  const groupedBlocks = mergeNearbyBlocks(blocks);
  
  // Create an overlay container
  const overlay = document.createElement("div");
  overlay.className = "manga-translator-overlay";
  overlay.dataset.mangaTranslatorFor = overlayId;
  overlay.style.position = "absolute";
  overlay.style.top = `${rect.top + window.scrollY}px`;
  overlay.style.left = `${rect.left + window.scrollX}px`;
  overlay.style.width = `${rect.width}px`;
  overlay.style.height = `${rect.height}px`;
  overlay.style.pointerEvents = "none";
  overlay.style.zIndex = "9998";
  
  // To scale the bounding boxes from original image size to displayed size
  const scaleX = rect.width / img.naturalWidth;
  const scaleY = rect.height / img.naturalHeight;
  
  groupedBlocks.forEach(block => {
    const { bbox } = block;
    if (!bbox) return;
    
    const centerX = (bbox.x + bbox.width / 2) * scaleX;
    const centerY = (bbox.y + bbox.height / 2) * scaleY;
    
    const blockDiv = document.createElement("div");
    blockDiv.style.position = "absolute";
    blockDiv.style.left = `${centerX}px`;
    blockDiv.style.top = `${centerY}px`;
    blockDiv.style.transform = "translate(-50%, -50%)"; // Center exactly over the original text
    
    const displayedWidth = bbox.width * scaleX;
    const displayedHeight = bbox.height * scaleY;
    const text = getDisplayText(block.items, displayMode);
    const layout = calculateTextLayout(displayedWidth, displayedHeight, text);

    // Keep the translated text centered on the original OCR area and paint out the source text.
    blockDiv.style.width = `${layout.width}px`;
    blockDiv.style.minHeight = `${layout.height}px`;
    blockDiv.style.maxHeight = `${layout.height}px`;
    blockDiv.style.maxWidth = `${layout.width}px`;
    blockDiv.style.height = `${layout.height}px`;
    
    // Compact white mask hides the original text without covering the whole bubble.
    blockDiv.style.backgroundColor = "rgba(255, 255, 255, 0.94)"; 
    blockDiv.style.color = "#111827";
    blockDiv.style.display = "flex";
    blockDiv.style.flexDirection = "column";
    blockDiv.style.justifyContent = "center";
    blockDiv.style.alignItems = "center";
    blockDiv.style.padding = "2px 6px";
    blockDiv.style.boxSizing = "border-box";
    blockDiv.style.border = "none";
    blockDiv.style.borderRadius = "8px";
    blockDiv.style.boxShadow = "0 0 0 3px rgba(255, 255, 255, 0.95)";
    blockDiv.style.fontFamily = "Arial, 'Helvetica Neue', sans-serif";
    blockDiv.style.fontSize = `${layout.fontSize}px`;
    blockDiv.style.lineHeight = "1.08";
    blockDiv.style.fontWeight = "900";
    blockDiv.style.textAlign = "center";
    blockDiv.style.zIndex = "10";
    blockDiv.style.letterSpacing = "0.01em";
    blockDiv.style.webkitTextStroke = "5px white";
    blockDiv.style.paintOrder = "stroke fill";
    blockDiv.style.textShadow = "0 0 2px white, 0 0 5px white, 0 0 8px white, 0 1px 2px rgba(0, 0, 0, 0.35)";
    blockDiv.style.overflow = "hidden";
    
    // Add a subtle hover effect (scale up slightly)
    blockDiv.style.transition = "transform 0.2s ease-in-out, z-index 0s";
    blockDiv.addEventListener('mouseenter', () => {
      blockDiv.style.transform = "translate(-50%, -50%) scale(1.05)";
      blockDiv.style.zIndex = "20"; // Bring to front on hover
    });
    blockDiv.addEventListener('mouseleave', () => {
      blockDiv.style.transform = "translate(-50%, -50%) scale(1)";
      blockDiv.style.zIndex = "10";
    });
    
    const romajiText = getCombinedText(block.items, "romaji");
    if ((displayMode === "romaji_translation" || displayMode === "romaji_only" || displayMode === "original_romaji") && romajiText) {
      appendTextLine(blockDiv, romajiText, true);
    }

    if (displayMode === "original_romaji") {
      appendTextLine(blockDiv, getCombinedText(block.items, "original_text"), false);
    } else if (displayMode !== "romaji_only") {
      appendTextLine(blockDiv, getCombinedText(block.items, "translated_text"), false);
    }
    
    overlay.appendChild(blockDiv);
  });
  
  document.body.appendChild(overlay);
  overlayRegistry.set(overlayId, {
    img,
    src: img.currentSrc || img.src,
    pageX: rect.left + window.scrollX,
    pageY: rect.top + window.scrollY,
  });
}

function getImageOverlayId(img: HTMLImageElement) {
  const existing = translatedImages.get(img);
  if (existing) return existing;

  const id = `manga-translator-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  translatedImages.set(img, id);
  return id;
}

function clearTranslationOverlays(img?: HTMLImageElement) {
  if (img) {
    const overlayId = translatedImages.get(img);
    if (overlayId) {
      document.querySelectorAll(`[data-manga-translator-for="${overlayId}"]`).forEach((node) => node.remove());
      translatedImages.delete(img);
      overlayRegistry.delete(overlayId);
    }
    return;
  }

  document.querySelectorAll(".manga-translator-overlay").forEach((node) => node.remove());
  overlayRegistry.clear();
}

function cleanupStaleTranslationOverlays() {
  overlayRegistry.forEach((entry, overlayId) => {
    const overlay = document.querySelector(`[data-manga-translator-for="${overlayId}"]`);
    if (!overlay) {
      overlayRegistry.delete(overlayId);
      return;
    }

    const rect = entry.img.getBoundingClientRect();
    const pageX = rect.left + window.scrollX;
    const pageY = rect.top + window.scrollY;
    const src = entry.img.currentSrc || entry.img.src;
    const movedTooFar = Math.abs(pageX - entry.pageX) > 80 || Math.abs(pageY - entry.pageY) > 80;

    if (!entry.img.isConnected || !src || src !== entry.src || rect.width < 20 || rect.height < 20 || movedTooFar) {
      overlay.remove();
      translatedImages.delete(entry.img);
      overlayRegistry.delete(overlayId);
    }
  });
}

function calculateTextLayout(displayedWidth: number, displayedHeight: number, text: string) {
  const width = clamp(displayedWidth * 0.72, 80, 300);
  const maxHeight = clamp(displayedHeight * 0.58, 26, 140);
  const textLength = Math.max(text.length, 1);

  for (let fontSize = 30; fontSize >= 9; fontSize -= 1) {
    const charsPerLine = Math.max(5, Math.floor(width / (fontSize * 0.55)));
    const lines = Math.max(1, Math.ceil(textLength / charsPerLine));
    const height = lines * fontSize * 1.08 + 8;

    if (height <= maxHeight) {
      return { width, height: Math.max(height, fontSize * 1.35), fontSize };
    }
  }

  const fontSize = 9;
  const charsPerLine = Math.max(5, Math.floor(width / (fontSize * 0.55)));
  const lines = Math.max(1, Math.ceil(textLength / charsPerLine));
  return { width, height: Math.min(lines * fontSize * 1.08 + 8, maxHeight), fontSize };
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function getDisplayText(items: any[], displayMode: string) {
  if (displayMode === "original_romaji") {
    return getCombinedText(items, "original_text");
  }

  if (displayMode === "romaji_only") {
    return getCombinedText(items, "romaji");
  }

  return getCombinedText(items, "translated_text");
}

function getCombinedText(items: any[], key: string) {
  return items
    .map((item) => String(item[key] || "").replace(/^\[Translated to [^\]]+\]:\s*/i, "").replace(/^\[Romaji\]:\s*/i, "").trim())
    .filter(Boolean)
    .join(" ");
}

function mergeNearbyBlocks(blocks: any[]) {
  const validBlocks = blocks.filter((block) => block.bbox);
  const groups: any[][] = [];

  validBlocks.forEach((block) => {
    const group = groups.find((items) => {
      if (block.bubble_id && items.some((item) => item.bubble_id === block.bubble_id)) {
        return true;
      }

      return items.some((item) => areBlocksClose(getPlacementBBox(item), getPlacementBBox(block)));
    });

    if (group) {
      group.push(block);
    } else {
      groups.push([block]);
    }
  });

  return groups.map((items) => {
    items.sort((a, b) => a.bbox.y - b.bbox.y || a.bbox.x - b.bbox.x);

    const placementBoxes = items.map(getPlacementBBox);
    const x1 = Math.min(...placementBoxes.map((bbox) => bbox.x));
    const y1 = Math.min(...placementBoxes.map((bbox) => bbox.y));
    const x2 = Math.max(...placementBoxes.map((bbox) => bbox.x + bbox.width));
    const y2 = Math.max(...placementBoxes.map((bbox) => bbox.y + bbox.height));

    return {
      bbox: {
        x: x1,
        y: y1,
        width: x2 - x1,
        height: y2 - y1,
      },
      items,
    };
  });
}

function getPlacementBBox(block: any) {
  return block.bubble_bbox || block.bbox;
}

function areBlocksClose(a: any, b: any) {
  const paddingX = Math.max(a.width, b.width) * 0.18;
  const paddingY = Math.max(a.height, b.height) * 0.18;

  return !(
    a.x + a.width + paddingX < b.x ||
    b.x + b.width + paddingX < a.x ||
    a.y + a.height + paddingY < b.y ||
    b.y + b.height + paddingY < a.y
  );
}

function appendTextLine(parent: HTMLElement, text: string, secondary: boolean) {
  if (!text) return;

  const line = document.createElement("div");
  line.textContent = text;

  if (secondary) {
    line.style.fontSize = "11px";
    line.style.color = "#6b7280";
    line.style.fontFamily = "sans-serif";
    line.style.fontWeight = "normal";
    line.style.marginBottom = "4px";
  }

  parent.appendChild(line);
}

function showTranslationProgress(label: string, current: number, total: number) {
  document.querySelectorAll(".manga-translator-progress").forEach((node) => node.remove());

  const container = document.createElement("div");
  container.className = "manga-translator-progress";
  container.style.position = "fixed";
  container.style.right = "18px";
  container.style.bottom = "18px";
  container.style.width = "260px";
  container.style.padding = "12px";
  container.style.background = "rgba(15, 23, 42, 0.92)";
  container.style.color = "white";
  container.style.borderRadius = "12px";
  container.style.boxShadow = "0 12px 32px rgba(0, 0, 0, 0.3)";
  container.style.zIndex = "2147483647";
  container.style.fontFamily = "Arial, sans-serif";
  container.style.fontSize = "13px";

  const text = document.createElement("div");
  text.style.marginBottom = "8px";
  text.style.fontWeight = "700";

  const track = document.createElement("div");
  track.style.height = "8px";
  track.style.background = "rgba(148, 163, 184, 0.35)";
  track.style.borderRadius = "999px";
  track.style.overflow = "hidden";

  const bar = document.createElement("div");
  bar.style.height = "100%";
  bar.style.width = "0%";
  bar.style.background = "linear-gradient(90deg, #818cf8, #22d3ee)";
  bar.style.borderRadius = "999px";
  bar.style.transition = "width 0.25s ease";

  track.appendChild(bar);
  container.appendChild(text);
  container.appendChild(track);
  document.body.appendChild(container);

  const update = (nextLabel: string, nextCurrent: number, nextTotal: number) => {
    const percent = nextTotal > 0 ? Math.round((nextCurrent / nextTotal) * 100) : 0;
    text.textContent = `${nextLabel} ${percent}%`;
    bar.style.width = `${Math.max(5, Math.min(100, percent))}%`;
  };

  update(label, current, total);

  return {
    update,
    remove: () => container.remove(),
  };
}
