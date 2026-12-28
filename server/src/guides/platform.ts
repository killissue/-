import type { GuideEntry } from "./types";

// 无障碍、性能、安全、隐私与 PWA 指南。
export const PLATFORM_GUIDES: GuideEntry[] = [
  {
    "id": "accessibility/accessibility",
    "category": "accessibility",
    "title": "网页无障碍开发指南",
    "originalTitle": "Accessibility Coding Guidelines",
    "summary": "This guide provides actionable DOs and DON'Ts"
  },
  {
    "id": "accessibility/accessible-error-announcement",
    "category": "accessibility",
    "title": "让错误提示可被读屏识别",
    "originalTitle": "Accessible Error Announcement",
    "summary": "Standard HTML5 validation provides visual fee"
  },
  {
    "id": "accessibility/accessible-generated-content",
    "category": "accessibility",
    "title": "让生成内容支持无障碍",
    "originalTitle": "Accessible generated content",
    "summary": "**ONLY** use the alt text argument when the t"
  },
  {
    "id": "accessibility/respect-os-text-scale",
    "category": "accessibility",
    "title": "遵循系统文字缩放",
    "originalTitle": "Respect Operating System Text Scale",
    "summary": "Users with visual impairments often configure"
  },
  {
    "id": "performance/batch-analytics-events",
    "category": "performance",
    "title": "延迟合并发送统计事件",
    "originalTitle": "Debounce and batch multiple analytics events",
    "summary": "Most analytics, telemetry, and Core Web Vital"
  },
  {
    "id": "performance/break-up-long-tasks",
    "category": "performance",
    "title": "拆分耗时的网页任务",
    "originalTitle": "Break Up Long Tasks",
    "summary": "Heavy computations or long loops can block th"
  },
  {
    "id": "performance/calculate-total-foreground-time",
    "category": "performance",
    "title": "计算页面在前台的累计时长",
    "originalTitle": "Calculate total foreground time",
    "summary": "This guide details how to accurately calculat"
  },
  {
    "id": "performance/conditional-async-dependencies",
    "category": "performance",
    "title": "按需异步加载依赖",
    "originalTitle": "Conditional Async Dependencies",
    "summary": "Top-level `await` allows modules to act as as"
  },
  {
    "id": "performance/defer-rendering-heavy-content",
    "category": "performance",
    "title": "延后渲染耗时内容",
    "originalTitle": "Defer rendering heavy content",
    "summary": "Web pages with extensive content—such as infi"
  },
  {
    "id": "performance/defer-work-until-scroll-ends",
    "category": "performance",
    "title": "滚动结束后再处理任务",
    "originalTitle": "Defer Work Until Scroll Ends",
    "summary": "Scrolling on the web should be smooth and res"
  },
  {
    "id": "performance/deliver-optimized-decorative-images",
    "category": "performance",
    "title": "优化网页装饰图的加载",
    "originalTitle": "Deliver Optimized Decorative Images",
    "summary": "Delivering optimized decorative images via CS"
  },
  {
    "id": "performance/deprioritize-background-fetches",
    "category": "performance",
    "title": "降低后台请求的优先级",
    "originalTitle": "Deprioritize background fetches",
    "summary": "When a page performs multiple simultaneous ne"
  },
  {
    "id": "performance/detect-initial-visibility-state",
    "category": "performance",
    "title": "判断页面打开时是否可见",
    "originalTitle": "Detect Initial Visibility State",
    "summary": "Determining if a page was initially loaded in"
  },
  {
    "id": "performance/efficient-background-processing",
    "category": "performance",
    "title": "高效处理后台任务",
    "originalTitle": "Efficient Background Processing",
    "summary": "Pause heavy background tasks when a component"
  },
  {
    "id": "performance/faster-spa-view-transitions",
    "category": "performance",
    "title": "用状态缓存加快单页应用切换",
    "originalTitle": "Faster SPA View Transitions via State Caching",
    "summary": "Enable instant navigation between views in a "
  },
  {
    "id": "performance/flicker-free-client-side-ab-testing",
    "category": "performance",
    "title": "避免网页对照实验切换时闪烁",
    "originalTitle": "Flicker-Free Client-Side A/B Testing",
    "summary": "Client-side A/B testing tools work by loading"
  },
  {
    "id": "performance/full-session-analytics",
    "category": "performance",
    "title": "统计整个会话的使用情况",
    "originalTitle": "Reliably measure full-session analytics and telemetry",
    "summary": "To reliably track analytics, Core Web Vitals,"
  },
  {
    "id": "performance/identify-heavy-scripts",
    "category": "performance",
    "title": "找出拖慢网页的脚本",
    "originalTitle": "Identify heavy-running JavaScript",
    "summary": "Heavy-running JavaScript can have a detriment"
  },
  {
    "id": "performance/identify-inp-causes",
    "category": "performance",
    "title": "定位交互响应慢的原因",
    "originalTitle": "Identify causes of poor INP",
    "summary": "Poor responsiveness to interactions leads to "
  },
  {
    "id": "performance/improve-next-page-load-performance",
    "category": "performance",
    "title": "加快下一个页面的加载",
    "originalTitle": "Improve next page load performance",
    "summary": "One of the most effective ways to improve pag"
  },
  {
    "id": "performance/interaction-paint-timing",
    "category": "performance",
    "title": "测量交互和页面切换的显示耗时",
    "originalTitle": "Measure interaction and soft-navigation paint timing",
    "summary": "Standard paint and responsiveness metrics lea"
  },
  {
    "id": "performance/interactions-in-complex-layouts",
    "category": "performance",
    "title": "优化复杂布局的交互响应",
    "originalTitle": "Optimizing Interactions in Complex Layouts",
    "summary": "Maintain high frame rates (60FPS) and elimina"
  },
  {
    "id": "performance/lazy-load-video-and-audio",
    "category": "performance",
    "title": "延迟加载视频和音频",
    "originalTitle": "Lazy load video and audio",
    "summary": "Media elements (`<video>` and `<audio>`) and "
  },
  {
    "id": "performance/optimize-image-priority",
    "category": "performance",
    "title": "优化图片加载优先级",
    "originalTitle": "Optimize image priority",
    "summary": "Browsers use heuristics to assign loading pri"
  },
  {
    "id": "performance/optimize-preload-priority",
    "category": "performance",
    "title": "优化预加载的优先级",
    "originalTitle": "Optimize preload priority",
    "summary": "Preloading resources with `<link rel=\"preload"
  },
  {
    "id": "performance/optimize-script-priority",
    "category": "performance",
    "title": "优化脚本加载优先级",
    "originalTitle": "Optimize script priority",
    "summary": "Browsers assign default priorities to scripts"
  },
  {
    "id": "performance/out-of-order-html-streaming",
    "category": "performance",
    "title": "打破页面顺序传输 HTML",
    "originalTitle": "Out-of-Order (OOO) HTML Streaming",
    "summary": "Out-of-Order (OOO) HTML Streaming (also known"
  },
  {
    "id": "performance/performance",
    "category": "performance",
    "title": "网页性能优化",
    "originalTitle": "Performance",
    "summary": "The Critical Rendering Path dictates how quic"
  },
  {
    "id": "performance/resolution-optimized-pseudo-elements",
    "category": "performance",
    "title": "按屏幕分辨率优化伪元素",
    "originalTitle": "Resolution Optimized Pseudo Elements",
    "summary": "Using resolution-optimized images in CSS pseu"
  },
  {
    "id": "performance/schedule-tasks-by-priority",
    "category": "performance",
    "title": "按优先级调度任务",
    "originalTitle": "Schedule Tasks By Priority",
    "summary": "When building complex web applications, tasks"
  },
  {
    "id": "privacy/privacy",
    "category": "privacy",
    "title": "网页隐私设计指南",
    "originalTitle": "Web Privacy Guidelines for Developers",
    "summary": "Web application developers must treat privacy"
  },
  {
    "id": "pwa/install-web-app",
    "category": "pwa",
    "title": "安装网页应用",
    "originalTitle": "Installing web applications",
    "summary": "Use the Web Install API to give users an expl"
  },
  {
    "id": "pwa/migrate-web-app-origin",
    "category": "pwa",
    "title": "迁移已安装网页应用的站点来源",
    "originalTitle": "Migrating the Origin of an Installed Web App",
    "summary": "Transferring an installed web app (PWA) to a "
  },
  {
    "id": "security/client-side-encryption",
    "category": "security",
    "title": "在浏览器端加密数据",
    "originalTitle": "Encrypt data client-side with WebCrypto",
    "summary": "Use the Web Cryptography API (`crypto.subtle`"
  },
  {
    "id": "security/digital-signatures",
    "category": "security",
    "title": "签署与验证数字签名",
    "originalTitle": "Sign and verify data with WebCrypto",
    "summary": "Use the Web Cryptography API (`crypto.subtle`"
  },
  {
    "id": "security/local-network-access",
    "category": "security",
    "title": "访问本地网络",
    "originalTitle": "Local Network Access",
    "summary": "When a web application served from a `public`"
  },
  {
    "id": "security/passkey-authentication",
    "category": "security",
    "title": "用通行密钥登录",
    "originalTitle": "Passkey Authentication",
    "summary": "This guide details how to implement returning"
  },
  {
    "id": "security/passkey-conditional-create",
    "category": "security",
    "title": "登录后按条件创建通行密钥",
    "originalTitle": "Passkey Conditional Create (Post-Login Promotion)",
    "summary": "This guide details how to automatically and s"
  },
  {
    "id": "security/passkey-management",
    "category": "security",
    "title": "管理通行密钥",
    "originalTitle": "Passkey Management",
    "summary": "This guide details how to enable users to vie"
  },
  {
    "id": "security/passkey-reauthentication",
    "category": "security",
    "title": "用通行密钥再次验证身份",
    "originalTitle": "Passkey Reauthentication",
    "summary": "This delta-focused guide details how to imple"
  },
  {
    "id": "security/passkey-registration",
    "category": "security",
    "title": "注册通行密钥",
    "originalTitle": "Passkey Registration",
    "summary": "This guide details how to enable users to reg"
  },
  {
    "id": "security/passkeys",
    "category": "security",
    "title": "通行密钥入门",
    "originalTitle": "Passkeys Orientation",
    "summary": "This guide provides high-density, action-orie"
  },
  {
    "id": "security/quick-sign-ins",
    "category": "security",
    "title": "用即时界面快速登录",
    "originalTitle": "Quick sign-ins with immediate UI mode",
    "summary": "Navigating an unauthenticated user to a dedic"
  },
  {
    "id": "security/restrict-outbound-connections",
    "category": "security",
    "title": "用允许列表限制对外连接",
    "originalTitle": "Restrict outbound network connections with Connection Allowlists",
    "summary": "The `Connection-Allowlist` HTTP response head"
  },
  {
    "id": "security/sanitize-untrusted-html",
    "category": "security",
    "title": "清理不可信的 HTML",
    "originalTitle": "Sanitizing Untrusted HTML",
    "summary": "Safely displaying user-generated HTML is a co"
  },
  {
    "id": "security/secure-external-subresources",
    "category": "security",
    "title": "安全加载网页外部资源",
    "originalTitle": "Secure external subresources with Subresource Integrity, CORS, and Referrer Policy",
    "summary": "When loading scripts, stylesheets, fonts, or "
  },
  {
    "id": "security/security",
    "category": "security",
    "title": "网页安全概览",
    "originalTitle": "Web Security",
    "summary": "Guidelines for implementing preventative secu"
  },
  {
    "id": "security/trusted-types",
    "category": "security",
    "title": "用可信类型防护网页脚本注入",
    "originalTitle": "Prevent DOM-based XSS attacks with Trusted Types",
    "summary": "Trusted Types is a security feature that help"
  },
  {
    "id": "security/validate-origins",
    "category": "security",
    "title": "比较和验证站点来源",
    "originalTitle": "Compare and validate web origins and sites",
    "summary": "While comparing `event.origin` against a fixe"
  },
  {
    "id": "security/verify-email-ownership",
    "category": "security",
    "title": "验证电子邮箱归属",
    "originalTitle": "Verify email address ownership",
    "summary": "When collecting an email address during sign-"
  },
];
