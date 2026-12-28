import type { GuideEntry } from "./types";

// 脚本、内置 AI、WebAssembly 与 WebMCP 指南。
export const RUNTIME_GUIDES: GuideEntry[] = [
  {
    "id": "built-in-ai/language-detection",
    "category": "built-in-ai",
    "title": "检测文本语言",
    "originalTitle": "Language Detection",
    "summary": "The **Language Detector API** is a client-sid"
  },
  {
    "id": "built-in-ai/language-model",
    "category": "built-in-ai",
    "title": "浏览器内置语言模型",
    "originalTitle": "Language Model",
    "summary": "The Prompt API allows developers to run natur"
  },
  {
    "id": "built-in-ai/prompt-api",
    "category": "built-in-ai",
    "title": "通过提示词接口调用语言模型",
    "originalTitle": "Language Model",
    "summary": "The Prompt API allows developers to run natur"
  },
  {
    "id": "built-in-ai/summarizer",
    "category": "built-in-ai",
    "title": "生成文本摘要",
    "originalTitle": "Summarizer",
    "summary": "The **Summarizer API** allows web developers "
  },
  {
    "id": "built-in-ai/translator",
    "category": "built-in-ai",
    "title": "翻译文本",
    "originalTitle": "Translator",
    "summary": "The **Translator API** allows developers to p"
  },
  {
    "id": "js/calculate-event-differentials",
    "category": "js",
    "title": "计算事件时间差并显示时长",
    "originalTitle": "Calculating Event Differentials and Formatting Durations with Temporal",
    "summary": "Calculating the time elapsed or remaining bet"
  },
  {
    "id": "js/capture-location-agnostic-data",
    "category": "js",
    "title": "记录与地点无关的日期和不完整日期",
    "originalTitle": "Capturing Location-Agnostic Data and Partial Dates with Temporal",
    "summary": "Recording chronological data that should rema"
  },
  {
    "id": "js/coordinate-global-events",
    "category": "js",
    "title": "协调跨时区事件的时间",
    "originalTitle": "Coordinating Global Events with Temporal",
    "summary": "Scheduling events across different time zones"
  },
  {
    "id": "js/sort-high-precision-timestamps",
    "category": "js",
    "title": "按高精度时间戳排序",
    "originalTitle": "Sorting High-Precision Timestamps with Temporal.Instant",
    "summary": "Log viewers, audit timelines, and telemetry U"
  },
  {
    "id": "js/support-global-calendar-systems",
    "category": "js",
    "title": "支持不同的历法",
    "originalTitle": "Supporting Global Calendar Systems with Temporal",
    "summary": "The traditional JavaScript `Date` object is b"
  },
  {
    "id": "wasm/cpp-on-the-web",
    "category": "wasm",
    "title": "将 C 和 C++ 编译为 WebAssembly",
    "originalTitle": "Compiling C and C++ to WebAssembly with Emscripten",
    "summary": "Use Emscripten (`emcc` and `em++`) to compile"
  },
  {
    "id": "webmcp/agentic-forms",
    "category": "webmcp",
    "title": "让 AI 可以操作网页表单",
    "originalTitle": "Agentic Forms",
    "summary": "The Declarative API transforms standard HTML "
  },
  {
    "id": "webmcp/agentic-javascript-tools",
    "category": "webmcp",
    "title": "为 AI 定义网页工具",
    "originalTitle": "Agentic JavaScript Tools",
    "summary": "The Imperative API uses `document.modelContex"
  },
  {
    "id": "webmcp/webmcp",
    "category": "webmcp",
    "title": "网页交互协议 WebMCP",
    "originalTitle": "WebMCP",
    "summary": "WebMCP is a browser-native JavaScript API tha"
  },
];
