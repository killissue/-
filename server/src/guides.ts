// 指南库 — 内置只读索引（209 篇上游指南及本地设计资料）
// 来源：GoogleChrome/modern-web-guidance（Apache-2.0），指南全文已搬入工作区
// ~/workspace/creative-harness/guides/<分类>/<名>.md；本索引为外部库快照
// （id 即相对路径，如 css/fluid-scaling；分类 / 标题 / 摘要取自上游索引），
// 用户不可在导演台内编辑。执行侧按任务包里的 path（guides/<id>.md）读全文。

export interface GuideEntry {
  id: string;
  category: string;
  title: string;
  summary: string;
}

// 本索引的本地条目与 Web 上游分开推荐；目录与手动搜索仍全量可读。
export const guideScope = (id: string): "project" | "web" => id.startsWith("characters/") ? "project" : "web";

export const GUIDES: GuideEntry[] = [
  {
    id: "characters/public-sign-figure",
    category: "基础人物",
    title: "公共标志小人",
    summary: "用户提供的可复用人形。正面站姿、侧面站姿、侧面行走 SVG 与原始骨骼动画源码。",
  },
  {
    "id": "accessibility/accessibility",
    "category": "accessibility",
    "title": "Accessibility Coding Guidelines",
    "summary": "This guide provides actionable DOs and DON'Ts"
  },
  {
    "id": "accessibility/accessible-error-announcement",
    "category": "accessibility",
    "title": "Accessible Error Announcement",
    "summary": "Standard HTML5 validation provides visual fee"
  },
  {
    "id": "accessibility/accessible-generated-content",
    "category": "accessibility",
    "title": "Accessible generated content",
    "summary": "**ONLY** use the alt text argument when the t"
  },
  {
    "id": "accessibility/respect-os-text-scale",
    "category": "accessibility",
    "title": "Respect Operating System Text Scale",
    "summary": "Users with visual impairments often configure"
  },
  {
    "id": "built-in-ai/language-detection",
    "category": "built-in-ai",
    "title": "Language Detection",
    "summary": "The **Language Detector API** is a client-sid"
  },
  {
    "id": "built-in-ai/language-model",
    "category": "built-in-ai",
    "title": "Language Model",
    "summary": "The Prompt API allows developers to run natur"
  },
  {
    "id": "built-in-ai/prompt-api",
    "category": "built-in-ai",
    "title": "Language Model",
    "summary": "The Prompt API allows developers to run natur"
  },
  {
    "id": "built-in-ai/summarizer",
    "category": "built-in-ai",
    "title": "Summarizer",
    "summary": "The **Summarizer API** allows web developers "
  },
  {
    "id": "built-in-ai/translator",
    "category": "built-in-ai",
    "title": "Translator",
    "summary": "The **Translator API** allows developers to p"
  },
  {
    "id": "css/animate-to-intrinsic-sizes",
    "category": "css",
    "title": "Animate to Intrinsic Sizes",
    "summary": "Animating elements to dynamic sizes like `blo"
  },
  {
    "id": "css/atrule-support-conditionals",
    "category": "css",
    "title": "Conditionally Apply CSS Based on At-Rule Support",
    "summary": "Use `@supports at-rule(@<at-rule name>) {…}` "
  },
  {
    "id": "css/calculate-with-intrinsic-sizes",
    "category": "css",
    "title": "Calculate With Intrinsic Sizes",
    "summary": "`calc-size()` is a CSS function for performin"
  },
  {
    "id": "css/child-state-based-styling",
    "category": "css",
    "title": "Child State Based Styling",
    "summary": "Historically, CSS selectors could only traver"
  },
  {
    "id": "css/content-based-styling",
    "category": "css",
    "title": "Content Based Styling",
    "summary": "Historically, applying different layouts to a"
  },
  {
    "id": "css/css-layout",
    "category": "css",
    "title": "CSS Layouts and Responsive Design",
    "summary": "1. [1 Fundamentals](#1-fundamentals)"
  },
  {
    "id": "css/css",
    "category": "css",
    "title": "CSS: Modern Architecture",
    "summary": "These guidelines provide a high-density refer"
  },
  {
    "id": "css/design-token-reactivity",
    "category": "css",
    "title": "Design Token Reactivity",
    "summary": "Often an author will need to make contextual "
  },
  {
    "id": "css/dynamic-sibling-styling",
    "category": "css",
    "title": "Styling siblings based on count and index",
    "summary": "Historically, applying unique styles to each "
  },
  {
    "id": "css/fluid-scaling",
    "category": "css",
    "title": "Fluid Scaling",
    "summary": "Fluid scaling allows components to adjust the"
  },
  {
    "id": "css/individual-transform-properties",
    "category": "css",
    "title": "Individual Transform Properties",
    "summary": "The `transform` property allows you to apply "
  },
  {
    "id": "css/overflow-clipping-control",
    "category": "css",
    "title": "Overflow Clipping Control",
    "summary": "While `overflow: hidden` is a \"blunt instrume"
  },
  {
    "id": "css/reduce-style-repetition",
    "category": "css",
    "title": "Reduce Style Repetition with CSS Functions",
    "summary": "Maintaining large stylesheets often leads to "
  },
  {
    "id": "css/responsive-design",
    "category": "css",
    "title": "Responsive design",
    "summary": "For the layout mechanics behind responsive UI"
  },
  {
    "id": "css/selector-atrule-combinations",
    "category": "css",
    "title": "Selector & @-rule Combinations",
    "summary": "We often need to combine filtering criteria o"
  },
  {
    "id": "css/size-aware-styling",
    "category": "css",
    "title": "Size Aware Styling",
    "summary": "Size-aware styling allows components to chang"
  },
  {
    "id": "css/style-parent-with-has",
    "category": "css",
    "title": "Style a Form Group When a Field Is Invalid with :has()",
    "summary": "Often, an error state requires styling elemen"
  },
  {
    "id": "css/usage-aware-component-variations",
    "category": "css",
    "title": "Semantic Component Adaptation",
    "summary": "Use style queries (`@container style()`) to t"
  },
  {
    "id": "forms/animated-select-picker",
    "category": "forms",
    "title": "Animated Select Picker",
    "summary": "The customizable select API offers a declarat"
  },
  {
    "id": "forms/autofill-address-form",
    "category": "forms",
    "title": "Build an address form that follows best practice",
    "summary": "Create a form that makes it as easy as possib"
  },
  {
    "id": "forms/autofill-highlight-inputs",
    "category": "forms",
    "title": "Customize the styling of autofilled form fields",
    "summary": "Use the CSS `:autofill` pseudo-class to repla"
  },
  {
    "id": "forms/autofill-payment-form",
    "category": "forms",
    "title": "Build a payment form that follows best practice",
    "summary": "Payment forms are the single most critical pa"
  },
  {
    "id": "forms/autofill-sign-in-form",
    "category": "forms",
    "title": "Build a sign-in form that follows best practice",
    "summary": "Use cross-platform browser features to build "
  },
  {
    "id": "forms/autofill-sign-up-form",
    "category": "forms",
    "title": "Build a sign-up form that follows best practice",
    "summary": "Use cross-platform browser features to build "
  },
  {
    "id": "forms/brand-consistent-forms",
    "category": "forms",
    "title": "Brand-Consistent Forms",
    "summary": "Customizing standard HTML form elements like "
  },
  {
    "id": "forms/branded-select-styling",
    "category": "forms",
    "title": "Branded Select Styling",
    "summary": "The customizable select API offers a declarat"
  },
  {
    "id": "forms/custom-select-picker-layouts",
    "category": "forms",
    "title": "Custom Select Picker Layouts",
    "summary": "The CSS property `appearance: base-select` un"
  },
  {
    "id": "forms/form-fields-automatically-fit-contents",
    "category": "forms",
    "title": "Form Fields Automatically Fit Contents",
    "summary": "By default, form controls like `<input>`, `<t"
  },
  {
    "id": "forms/forms",
    "category": "forms",
    "title": "Forms",
    "summary": "```html"
  },
  {
    "id": "forms/ime-safe-enter-submit",
    "category": "forms",
    "title": "IME-safe enter-to-submit",
    "summary": "Many chat interfaces submit their message whe"
  },
  {
    "id": "forms/required-field-feedback",
    "category": "forms",
    "title": "Required Field Feedback",
    "summary": "Marking required fields with an error state i"
  },
  {
    "id": "forms/rich-media-picker",
    "category": "forms",
    "title": "Rich Media Picker (Customizable Select)",
    "summary": "The native `<select>` element was historicall"
  },
  {
    "id": "forms/select-menu-interaction",
    "category": "forms",
    "title": "Select Menu Interaction",
    "summary": "For mandatory dropdowns (e.g., \"Choose a Coun"
  },
  {
    "id": "forms/slider",
    "category": "forms",
    "title": "Brand-Consistent Range Slider",
    "summary": "Use a labeled `<input type=\"range\">` rather t"
  },
  {
    "id": "forms/sms-otp-form",
    "category": "forms",
    "title": "SMS OTP form verification",
    "summary": "Delivering a one-time passcode (OTP) via SMS "
  },
  {
    "id": "forms/switch",
    "category": "forms",
    "title": "Build Accessible Switch Controls",
    "summary": "Use the HTML `switch` attribute on `<input ty"
  },
  {
    "id": "forms/validate-input-after-interaction",
    "category": "forms",
    "title": "Validate Input After Interaction",
    "summary": "Displaying validation errors the moment a use"
  },
  {
    "id": "html/accessible-web-components",
    "category": "html",
    "title": "Accessible Web Components",
    "summary": "A shadow boundary changes how semantics and A"
  },
  {
    "id": "html/custom-elements",
    "category": "html",
    "title": "Custom Elements",
    "summary": "A custom element is a class registered agains"
  },
  {
    "id": "html/form-associated-custom-elements",
    "category": "html",
    "title": "Form-Associated Custom Elements",
    "summary": "Do not fall back to a hidden `<input>` to sur"
  },
  {
    "id": "html/html",
    "category": "html",
    "title": "HTML",
    "summary": "1. Fundamental Semantics and Validation"
  },
  {
    "id": "html/prerendering-custom-elements",
    "category": "html",
    "title": "Pre-rendering custom elements",
    "summary": "Pre-rendering means shipping a custom element"
  },
  {
    "id": "html/shadow-dom",
    "category": "html",
    "title": "Shadow DOM, Templates & Slots",
    "summary": "A shadow root is an encapsulated DOM subtree "
  },
  {
    "id": "html/styling-web-components",
    "category": "html",
    "title": "Styling Web Components",
    "summary": "Shadow DOM is a style boundary: page rules do"
  },
  {
    "id": "html/web-components",
    "category": "html",
    "title": "Web Components Orientation",
    "summary": "Web Components are Custom Elements, Shadow DO"
  },
  {
    "id": "js/calculate-event-differentials",
    "category": "js",
    "title": "Calculating Event Differentials and Formatting Durations with Temporal",
    "summary": "Calculating the time elapsed or remaining bet"
  },
  {
    "id": "js/capture-location-agnostic-data",
    "category": "js",
    "title": "Capturing Location-Agnostic Data and Partial Dates with Temporal",
    "summary": "Recording chronological data that should rema"
  },
  {
    "id": "js/coordinate-global-events",
    "category": "js",
    "title": "Coordinating Global Events with Temporal",
    "summary": "Scheduling events across different time zones"
  },
  {
    "id": "js/sort-high-precision-timestamps",
    "category": "js",
    "title": "Sorting High-Precision Timestamps with Temporal.Instant",
    "summary": "Log viewers, audit timelines, and telemetry U"
  },
  {
    "id": "js/support-global-calendar-systems",
    "category": "js",
    "title": "Supporting Global Calendar Systems with Temporal",
    "summary": "The traditional JavaScript `Date` object is b"
  },
  {
    "id": "performance/batch-analytics-events",
    "category": "performance",
    "title": "Debounce and batch multiple analytics events",
    "summary": "Most analytics, telemetry, and Core Web Vital"
  },
  {
    "id": "performance/break-up-long-tasks",
    "category": "performance",
    "title": "Break Up Long Tasks",
    "summary": "Heavy computations or long loops can block th"
  },
  {
    "id": "performance/calculate-total-foreground-time",
    "category": "performance",
    "title": "Calculate total foreground time",
    "summary": "This guide details how to accurately calculat"
  },
  {
    "id": "performance/conditional-async-dependencies",
    "category": "performance",
    "title": "Conditional Async Dependencies",
    "summary": "Top-level `await` allows modules to act as as"
  },
  {
    "id": "performance/defer-rendering-heavy-content",
    "category": "performance",
    "title": "Defer rendering heavy content",
    "summary": "Web pages with extensive content—such as infi"
  },
  {
    "id": "performance/defer-work-until-scroll-ends",
    "category": "performance",
    "title": "Defer Work Until Scroll Ends",
    "summary": "Scrolling on the web should be smooth and res"
  },
  {
    "id": "performance/deliver-optimized-decorative-images",
    "category": "performance",
    "title": "Deliver Optimized Decorative Images",
    "summary": "Delivering optimized decorative images via CS"
  },
  {
    "id": "performance/deprioritize-background-fetches",
    "category": "performance",
    "title": "Deprioritize background fetches",
    "summary": "When a page performs multiple simultaneous ne"
  },
  {
    "id": "performance/detect-initial-visibility-state",
    "category": "performance",
    "title": "Detect Initial Visibility State",
    "summary": "Determining if a page was initially loaded in"
  },
  {
    "id": "performance/efficient-background-processing",
    "category": "performance",
    "title": "Efficient Background Processing",
    "summary": "Pause heavy background tasks when a component"
  },
  {
    "id": "performance/faster-spa-view-transitions",
    "category": "performance",
    "title": "Faster SPA View Transitions via State Caching",
    "summary": "Enable instant navigation between views in a "
  },
  {
    "id": "performance/flicker-free-client-side-ab-testing",
    "category": "performance",
    "title": "Flicker-Free Client-Side A/B Testing",
    "summary": "Client-side A/B testing tools work by loading"
  },
  {
    "id": "performance/full-session-analytics",
    "category": "performance",
    "title": "Reliably measure full-session analytics and telemetry",
    "summary": "To reliably track analytics, Core Web Vitals,"
  },
  {
    "id": "performance/identify-heavy-scripts",
    "category": "performance",
    "title": "Identify heavy-running JavaScript",
    "summary": "Heavy-running JavaScript can have a detriment"
  },
  {
    "id": "performance/identify-inp-causes",
    "category": "performance",
    "title": "Identify causes of poor INP",
    "summary": "Poor responsiveness to interactions leads to "
  },
  {
    "id": "performance/improve-next-page-load-performance",
    "category": "performance",
    "title": "Improve next page load performance",
    "summary": "One of the most effective ways to improve pag"
  },
  {
    "id": "performance/interaction-paint-timing",
    "category": "performance",
    "title": "Measure interaction and soft-navigation paint timing",
    "summary": "Standard paint and responsiveness metrics lea"
  },
  {
    "id": "performance/interactions-in-complex-layouts",
    "category": "performance",
    "title": "Optimizing Interactions in Complex Layouts",
    "summary": "Maintain high frame rates (60FPS) and elimina"
  },
  {
    "id": "performance/lazy-load-video-and-audio",
    "category": "performance",
    "title": "Lazy load video and audio",
    "summary": "Media elements (`<video>` and `<audio>`) and "
  },
  {
    "id": "performance/optimize-image-priority",
    "category": "performance",
    "title": "Optimize image priority",
    "summary": "Browsers use heuristics to assign loading pri"
  },
  {
    "id": "performance/optimize-preload-priority",
    "category": "performance",
    "title": "Optimize preload priority",
    "summary": "Preloading resources with `<link rel=\"preload"
  },
  {
    "id": "performance/optimize-script-priority",
    "category": "performance",
    "title": "Optimize script priority",
    "summary": "Browsers assign default priorities to scripts"
  },
  {
    "id": "performance/out-of-order-html-streaming",
    "category": "performance",
    "title": "Out-of-Order (OOO) HTML Streaming",
    "summary": "Out-of-Order (OOO) HTML Streaming (also known"
  },
  {
    "id": "performance/performance",
    "category": "performance",
    "title": "Performance",
    "summary": "The Critical Rendering Path dictates how quic"
  },
  {
    "id": "performance/resolution-optimized-pseudo-elements",
    "category": "performance",
    "title": "Resolution Optimized Pseudo Elements",
    "summary": "Using resolution-optimized images in CSS pseu"
  },
  {
    "id": "performance/schedule-tasks-by-priority",
    "category": "performance",
    "title": "Schedule Tasks By Priority",
    "summary": "When building complex web applications, tasks"
  },
  {
    "id": "privacy/privacy",
    "category": "privacy",
    "title": "Web Privacy Guidelines for Developers",
    "summary": "Web application developers must treat privacy"
  },
  {
    "id": "pwa/install-web-app",
    "category": "pwa",
    "title": "Installing web applications",
    "summary": "Use the Web Install API to give users an expl"
  },
  {
    "id": "pwa/migrate-web-app-origin",
    "category": "pwa",
    "title": "Migrating the Origin of an Installed Web App",
    "summary": "Transferring an installed web app (PWA) to a "
  },
  {
    "id": "security/client-side-encryption",
    "category": "security",
    "title": "Encrypt data client-side with WebCrypto",
    "summary": "Use the Web Cryptography API (`crypto.subtle`"
  },
  {
    "id": "security/digital-signatures",
    "category": "security",
    "title": "Sign and verify data with WebCrypto",
    "summary": "Use the Web Cryptography API (`crypto.subtle`"
  },
  {
    "id": "security/local-network-access",
    "category": "security",
    "title": "Local Network Access",
    "summary": "When a web application served from a `public`"
  },
  {
    "id": "security/passkey-authentication",
    "category": "security",
    "title": "Passkey Authentication",
    "summary": "This guide details how to implement returning"
  },
  {
    "id": "security/passkey-conditional-create",
    "category": "security",
    "title": "Passkey Conditional Create (Post-Login Promotion)",
    "summary": "This guide details how to automatically and s"
  },
  {
    "id": "security/passkey-management",
    "category": "security",
    "title": "Passkey Management",
    "summary": "This guide details how to enable users to vie"
  },
  {
    "id": "security/passkey-reauthentication",
    "category": "security",
    "title": "Passkey Reauthentication",
    "summary": "This delta-focused guide details how to imple"
  },
  {
    "id": "security/passkey-registration",
    "category": "security",
    "title": "Passkey Registration",
    "summary": "This guide details how to enable users to reg"
  },
  {
    "id": "security/passkeys",
    "category": "security",
    "title": "Passkeys Orientation",
    "summary": "This guide provides high-density, action-orie"
  },
  {
    "id": "security/quick-sign-ins",
    "category": "security",
    "title": "Quick sign-ins with immediate UI mode",
    "summary": "Navigating an unauthenticated user to a dedic"
  },
  {
    "id": "security/restrict-outbound-connections",
    "category": "security",
    "title": "Restrict outbound network connections with Connection Allowlists",
    "summary": "The `Connection-Allowlist` HTTP response head"
  },
  {
    "id": "security/sanitize-untrusted-html",
    "category": "security",
    "title": "Sanitizing Untrusted HTML",
    "summary": "Safely displaying user-generated HTML is a co"
  },
  {
    "id": "security/secure-external-subresources",
    "category": "security",
    "title": "Secure external subresources with Subresource Integrity, CORS, and Referrer Policy",
    "summary": "When loading scripts, stylesheets, fonts, or "
  },
  {
    "id": "security/security",
    "category": "security",
    "title": "Web Security",
    "summary": "Guidelines for implementing preventative secu"
  },
  {
    "id": "security/trusted-types",
    "category": "security",
    "title": "Prevent DOM-based XSS attacks with Trusted Types",
    "summary": "Trusted Types is a security feature that help"
  },
  {
    "id": "security/validate-origins",
    "category": "security",
    "title": "Compare and validate web origins and sites",
    "summary": "While comparing `event.origin` against a fixe"
  },
  {
    "id": "security/verify-email-ownership",
    "category": "security",
    "title": "Verify email address ownership",
    "summary": "When collecting an email address during sign-"
  },
  {
    "id": "ui-atoms/carousel-slide-effects",
    "category": "ui-atoms",
    "title": "Build Carousel Slide Effects",
    "summary": "Carousel slide effects are a great way to add"
  },
  {
    "id": "ui-atoms/component-specific-light-dark-theme",
    "category": "ui-atoms",
    "title": "Component-specific light/dark themes",
    "summary": "While more commonly set on the root, the `col"
  },
  {
    "id": "ui-atoms/icons",
    "category": "ui-atoms",
    "title": "Using and managing icons",
    "summary": "Icon storage and rendering are separate choic"
  },
  {
    "id": "ui-atoms/position-aware-tooltips",
    "category": "ui-atoms",
    "title": "Position Aware Tooltips",
    "summary": "When building tooltips or popovers with CSS A"
  },
  {
    "id": "ui-atoms/pull-to-reveal",
    "category": "ui-atoms",
    "title": "Pull to Reveal",
    "summary": "\"Pull to reveal\" is a UI pattern where conten"
  },
  {
    "id": "ui-atoms/responsive-table",
    "category": "ui-atoms",
    "title": "Responsive tables",
    "summary": "Large data tables often become unreadable on "
  },
  {
    "id": "ui-atoms/scroll-position-aware-elements",
    "category": "ui-atoms",
    "title": "Scroll Position Aware Elements",
    "summary": "Improve the user experience of floating butto"
  },
  {
    "id": "ui-atoms/scroll-progress-indicator",
    "category": "ui-atoms",
    "title": "Build a Scroll Progress Indicator",
    "summary": "A scroll progress indicator is a common user "
  },
  {
    "id": "ui-atoms/scrollability-affordance-hints",
    "category": "ui-atoms",
    "title": "Scrollability Affordance Hints",
    "summary": "Scrollability hints show users that a region "
  },
  {
    "id": "ui-atoms/shrinking-header-on-scroll",
    "category": "ui-atoms",
    "title": "Shrinking header on scroll",
    "summary": "A shrinking header on scroll is a common UI p"
  },
  {
    "id": "ui-atoms/single-line-overflow",
    "category": "ui-atoms",
    "title": "Single-line text overflow",
    "summary": "Text that has to stay on one line (tab and ch"
  },
  {
    "id": "ui-atoms/state-aware-sticky-headers",
    "category": "ui-atoms",
    "title": "State-Aware Sticky Headers",
    "summary": "Sticky headers are a common UI pattern, but t"
  },
  {
    "id": "ui-atoms/viewport-aware-dropdowns",
    "category": "ui-atoms",
    "title": "Viewport-Aware Dropdowns",
    "summary": "A revealed action panel or popover button gro"
  },
  {
    "id": "ui-behaviors/2d-panning",
    "category": "ui-behaviors",
    "title": "Two-Dimensional Panning",
    "summary": "When a user scrolls a two-dimensional scroll "
  },
  {
    "id": "ui-behaviors/anchor-positioning-tab-underline",
    "category": "ui-behaviors",
    "title": "Anchor Positioning Tab Underline",
    "summary": "In a tab menu, provide a visual indicator sho"
  },
  {
    "id": "ui-behaviors/animate-element-entry-exit",
    "category": "ui-behaviors",
    "title": "Animate Element Entry and Exit",
    "summary": "In the past, CSS transitions could not animat"
  },
  {
    "id": "ui-behaviors/animate-to-from-top-layer",
    "category": "ui-behaviors",
    "title": "Animate Elements To and From Top Layer",
    "summary": "Elements that render in the \"top layer\" (like"
  },
  {
    "id": "ui-behaviors/carousel-snap-highlights",
    "category": "ui-behaviors",
    "title": "Carousel Snap Highlights",
    "summary": "Scroll-state container queries allow you to s"
  },
  {
    "id": "ui-behaviors/consistent-cross-document-transitions",
    "category": "ui-behaviors",
    "title": "Consistent Cross-Document Transitions",
    "summary": "Cross-document view transitions animate eleme"
  },
  {
    "id": "ui-behaviors/cross-document-transitions",
    "category": "ui-behaviors",
    "title": "Cross-Document Transitions",
    "summary": "Cross-document view transitions allow you to "
  },
  {
    "id": "ui-behaviors/custom-button-actions",
    "category": "ui-behaviors",
    "title": "Custom Button Actions",
    "summary": "The Invoker Commands API allows buttons to tr"
  },
  {
    "id": "ui-behaviors/declarative-dialog-popover-control",
    "category": "ui-behaviors",
    "title": "Declarative Dialog and Popover Control",
    "summary": "Use the Invoker Commands API to toggle the vi"
  },
  {
    "id": "ui-behaviors/directional-navigation-transitions",
    "category": "ui-behaviors",
    "title": "Directional Navigation Transitions",
    "summary": "Single Page Applications (SPAs) provide the a"
  },
  {
    "id": "ui-behaviors/drag-and-drop",
    "category": "ui-behaviors",
    "title": "Rearrange Items with Drag and Drop",
    "summary": "Add reordering to an existing list or row, ve"
  },
  {
    "id": "ui-behaviors/drag",
    "category": "ui-behaviors",
    "title": "Build a Draggable Element",
    "summary": "Add dragging to an existing floating element "
  },
  {
    "id": "ui-behaviors/dynamic-sibling-animations",
    "category": "ui-behaviors",
    "title": "Creating a stagger animation",
    "summary": "Stagger animations provide an interesting eff"
  },
  {
    "id": "ui-behaviors/dynamic-sort",
    "category": "ui-behaviors",
    "title": "Handling dynamic user-triggered changes to sort order",
    "summary": "Use this pattern when a user action reorders "
  },
  {
    "id": "ui-behaviors/group-element-transitions",
    "category": "ui-behaviors",
    "title": "Smoothly rearrange cards, lists, and groups of elements on add, remove, or reorder",
    "summary": "As items are added or removed from a list, or"
  },
  {
    "id": "ui-behaviors/highlight-text-ranges",
    "category": "ui-behaviors",
    "title": "Highlight Text Ranges",
    "summary": "The CSS Custom Highlight API lets you style a"
  },
  {
    "id": "ui-behaviors/interactive-content-reveal",
    "category": "ui-behaviors",
    "title": "Interactive Content Reveal",
    "summary": "Add performant, interactive reveal effects to"
  },
  {
    "id": "ui-behaviors/interest-triggered-action-previews",
    "category": "ui-behaviors",
    "title": "Interest Triggered Action Previews",
    "summary": "It can be beneficial to provide users a previ"
  },
  {
    "id": "ui-behaviors/interest-triggered-tooltips",
    "category": "ui-behaviors",
    "title": "Show a tooltip when hovering",
    "summary": "Users expect to see additional related inform"
  },
  {
    "id": "ui-behaviors/light-dismiss-a-dialog",
    "category": "ui-behaviors",
    "title": "Light-Dismiss a Dialog",
    "summary": "Modern modal dialogs often support \"light-dis"
  },
  {
    "id": "ui-behaviors/motion",
    "category": "ui-behaviors",
    "title": "Motion",
    "summary": "```css"
  },
  {
    "id": "ui-behaviors/move-dom-element-without-losing-state",
    "category": "ui-behaviors",
    "title": "Move DOM Element Without Losing State",
    "summary": "When reparenting DOM elements using tradition"
  },
  {
    "id": "ui-behaviors/parallax-scroll-effects",
    "category": "ui-behaviors",
    "title": "Build a Parallax Effect on Scroll",
    "summary": "A parallax effect on scroll is a visual techn"
  },
  {
    "id": "ui-behaviors/persistent-top-layer-ui",
    "category": "ui-behaviors",
    "title": "Persistent Top Layer UI",
    "summary": "When moving an open `<dialog>`, `popover`, or"
  },
  {
    "id": "ui-behaviors/physics-based-easing",
    "category": "ui-behaviors",
    "title": "Physics Based Easing",
    "summary": "Traditional CSS easing functions like `ease-i"
  },
  {
    "id": "ui-behaviors/platform-controls-dismiss-dialog",
    "category": "ui-behaviors",
    "title": "Platform Controls Dismiss Dialog",
    "summary": "When a modal dialog is open, users expect to "
  },
  {
    "id": "ui-behaviors/prevent-page-scroll-under-modal-dialog",
    "category": "ui-behaviors",
    "title": "Prevent the Page Underneath a Modal Dialog from Scrolling",
    "summary": "When a `<dialog>` element is opened as a moda"
  },
  {
    "id": "ui-behaviors/same-document-transitions",
    "category": "ui-behaviors",
    "title": "Same Document Transitions",
    "summary": "Web sites often provide multiple views of an "
  },
  {
    "id": "ui-behaviors/scoped-component-transitions",
    "category": "ui-behaviors",
    "title": "Scoped Component Transitions",
    "summary": "Starting a view transition with `document.sta"
  },
  {
    "id": "ui-behaviors/scroll-completion-effects",
    "category": "ui-behaviors",
    "title": "Triggering Effects After Programmatic Scrolling Completes",
    "summary": "When programmatically scrolling to a section "
  },
  {
    "id": "ui-behaviors/scroll-entry-exit-effects",
    "category": "ui-behaviors",
    "title": "Add entry and exit effects to elements as they enter or exit the scrollport",
    "summary": "Entry and exit effects are animations that ar"
  },
  {
    "id": "ui-behaviors/scroll-snap-realtime-feedback",
    "category": "ui-behaviors",
    "title": "Scroll Snap Real-Time Feedback",
    "summary": "Users expect immediate visual feedback when i"
  },
  {
    "id": "ui-behaviors/scroll-snap-state-sync",
    "category": "ui-behaviors",
    "title": "Scroll Snap State Sync",
    "summary": "Synchronizing UI state with a scrollable cont"
  },
  {
    "id": "ui-behaviors/scroll-target-on-load",
    "category": "ui-behaviors",
    "title": "Set a scroll target for the initial render",
    "summary": "The CSS property `scroll-initial-target` offe"
  },
  {
    "id": "ui-behaviors/scrollytelling",
    "category": "ui-behaviors",
    "title": "Scrollytelling",
    "summary": "Scrollytelling is a popular technique used to"
  },
  {
    "id": "ui-behaviors/search-hidden-content",
    "category": "ui-behaviors",
    "title": "Search hidden content",
    "summary": "Web interfaces often hide content from view t"
  },
  {
    "id": "ui-behaviors/sortable-table",
    "category": "ui-behaviors",
    "title": "Sortable Table",
    "summary": "Use this pattern to let users sort a data tab"
  },
  {
    "id": "ui-behaviors/spatial-navigation",
    "category": "ui-behaviors",
    "title": "Spatial Navigation (Directional Keypad Focus)",
    "summary": "Directional focus navigation (using arrow key"
  },
  {
    "id": "ui-behaviors/swipe-to-remove",
    "category": "ui-behaviors",
    "title": "Swipe to remove",
    "summary": "Swipe-to-remove patterns are common in mobile"
  },
  {
    "id": "ui-behaviors/swipe-to-reveal",
    "category": "ui-behaviors",
    "title": "Swipe to reveal",
    "summary": "Swipe-to-reveal patterns let users slide a fo"
  },
  {
    "id": "ui-components/accordion",
    "category": "ui-components",
    "title": "Accordion",
    "summary": "Build accordions from a set of adjacent `deta"
  },
  {
    "id": "ui-components/app-menus",
    "category": "ui-components",
    "title": "Build an application menu bar",
    "summary": "An application menu bar (File, Edit, View, He"
  },
  {
    "id": "ui-components/breadcrumbs",
    "category": "ui-components",
    "title": "Build breadcrumbs",
    "summary": "Breadcrumbs show where the user is in a site "
  },
  {
    "id": "ui-components/card",
    "category": "ui-components",
    "title": "Build a Card",
    "summary": "A card groups one related piece of content or"
  },
  {
    "id": "ui-components/carousel",
    "category": "ui-components",
    "title": "Build a carousel",
    "summary": "Build a carousel for a finite set of related "
  },
  {
    "id": "ui-components/checkbox",
    "category": "ui-components",
    "title": "Styling Checkboxes",
    "summary": "Use semantic, accessible HTML with each check"
  },
  {
    "id": "ui-components/copy-button",
    "category": "ui-components",
    "title": "Copy button",
    "summary": "Build a button that copies the text of anothe"
  },
  {
    "id": "ui-components/dark-mode-toggle",
    "category": "ui-components",
    "title": "Dark mode toggles",
    "summary": "A dark mode toggle lets users override the sy"
  },
  {
    "id": "ui-components/dialog",
    "category": "ui-components",
    "title": "Dialog",
    "summary": "Use the native `<dialog>` element for modal a"
  },
  {
    "id": "ui-components/hovercard",
    "category": "ui-components",
    "title": "Build an interactive hovercard",
    "summary": "Hovercards provide an interactive preview of "
  },
  {
    "id": "ui-components/menu",
    "category": "ui-components",
    "title": "Build a popup menu",
    "summary": "This guide covers one popup menu: a list of c"
  },
  {
    "id": "ui-components/navbar",
    "category": "ui-components",
    "title": "Responsive Site Navigation",
    "summary": "Build a site navigation bar that uses one sem"
  },
  {
    "id": "ui-components/navigation-drawer",
    "category": "ui-components",
    "title": "Navigation Drawer",
    "summary": "A navigation drawer is a panel that slides in"
  },
  {
    "id": "ui-components/persistent-app-tours",
    "category": "ui-components",
    "title": "Creating Persistent App Tours",
    "summary": "Onboarding tours require overlays that persis"
  },
  {
    "id": "ui-components/persistent-toast-notifications",
    "category": "ui-components",
    "title": "Creating Toast Notifications",
    "summary": "Toast notifications are transient status mess"
  },
  {
    "id": "ui-components/progress-ring",
    "category": "ui-components",
    "title": "Progress ring",
    "summary": "A progress ring (or circular progress bar) pr"
  },
  {
    "id": "ui-components/progress",
    "category": "ui-components",
    "title": "Build a Styled Progress Bar",
    "summary": "The `<progress>` element is the semantic way "
  },
  {
    "id": "ui-components/scrollspy",
    "category": "ui-components",
    "title": "Build a Scrollspy Navigation",
    "summary": "A scrollspy navigation is a common UI pattern"
  },
  {
    "id": "ui-components/spinner",
    "category": "ui-components",
    "title": "Loading spinner",
    "summary": "A loading spinner (or activity indicator) inf"
  },
  {
    "id": "ui-components/stack-drill-down",
    "category": "ui-components",
    "title": "Stack Drill Down",
    "summary": "A stack drill-down is a hierarchical navigati"
  },
  {
    "id": "ui-components/tabs",
    "category": "ui-components",
    "title": "Tabbed interfaces",
    "summary": "Instead of manually implementing a roving tab"
  },
  {
    "id": "ui-components/toolbar",
    "category": "ui-components",
    "title": "Build a toolbar",
    "summary": "A toolbar groups related controls (formatting"
  },
  {
    "id": "user-experience/content-first-noise-reduction",
    "category": "user-experience",
    "title": "Maximize content and reduce noise",
    "summary": "Users come for the content. Keep the page fra"
  },
  {
    "id": "user-experience/form-factor-adaptation",
    "category": "user-experience",
    "title": "Adapt to the form factor",
    "summary": "The same interface runs on phones, laptops, a"
  },
  {
    "id": "user-experience/natural-interactions",
    "category": "user-experience",
    "title": "Implement natural interactions",
    "summary": "Interfaces feel natural when every input gets"
  },
  {
    "id": "visual-design/adapt-scrollbar-to-contrast-preferences",
    "category": "visual-design",
    "title": "Adapt scrollbar to high-contrast preferences",
    "summary": "Users who enable high-contrast modes in their"
  },
  {
    "id": "visual-design/apply-webgl-shaders",
    "category": "visual-design",
    "title": "Apply WebGL shaders to HTML content",
    "summary": "WebGL shaders provide powerful GPU-accelerate"
  },
  {
    "id": "visual-design/browser-ui-theming",
    "category": "visual-design",
    "title": "Theming browser-generated UI",
    "summary": "Most browser-generated UI can be customized t"
  },
  {
    "id": "visual-design/color",
    "category": "visual-design",
    "title": "Color",
    "summary": "**Don't use color alone to indicate the prese"
  },
  {
    "id": "visual-design/complex-shapes",
    "category": "visual-design",
    "title": "Complex Shapes",
    "summary": "To clip elements to complex, free-form shapes"
  },
  {
    "id": "visual-design/contrast-color",
    "category": "visual-design",
    "title": "Ensure text readability with dynamic background colors",
    "summary": "When building reusable UI components (like ba"
  },
  {
    "id": "visual-design/custom-text-decorations",
    "category": "visual-design",
    "title": "Custom text decorations",
    "summary": "Use the native `text-decoration` properties t"
  },
  {
    "id": "visual-design/customize-scrollbar-color-and-thickness",
    "category": "visual-design",
    "title": "Customize the color or thickness of a scrollbar",
    "summary": "You can customize the appearance of scrollbar"
  },
  {
    "id": "visual-design/dark-mode",
    "category": "visual-design",
    "title": "Dark mode",
    "summary": "The `color-scheme` property indicates which c"
  },
  {
    "id": "visual-design/equal-width-text-lines",
    "category": "visual-design",
    "title": "Equal-Width Text Lines",
    "summary": "Poster-style lockups where each line is scale"
  },
  {
    "id": "visual-design/export-html-media-from-canvas",
    "category": "visual-design",
    "title": "Export HTML content from canvas",
    "summary": "Web applications frequently need to capture a"
  },
  {
    "id": "visual-design/expose-canvas-content-to-browser-features",
    "category": "visual-design",
    "title": "Expose canvas content to browser features",
    "summary": "Regular `<canvas>` content is not exposed to "
  },
  {
    "id": "visual-design/improve-text-layout-and-legibility",
    "category": "visual-design",
    "title": "Improve Text Layout and Legibility",
    "summary": "The layout of text, particularly at the ends "
  },
  {
    "id": "visual-design/interactive-content-in-3d-scenes",
    "category": "visual-design",
    "title": "Enable interactive HTML content in 3D scenes",
    "summary": "The HTML-in-Canvas API allows rendering real "
  },
  {
    "id": "visual-design/precise-text-alignment",
    "category": "visual-design",
    "title": "Precise Text Alignment",
    "summary": "Browsers automatically add extra whitespace a"
  },
  {
    "id": "visual-design/shaped-cutouts",
    "category": "visual-design",
    "title": "Shaped Cutouts",
    "summary": "CSS Masking allows you to clip an element to "
  },
  {
    "id": "visual-design/soft-edge-content-fade",
    "category": "visual-design",
    "title": "Soft Edge Content Fade",
    "summary": "To apply a transparency gradient to the edges"
  },
  {
    "id": "visual-design/typography",
    "category": "visual-design",
    "title": "Typography",
    "summary": "```css"
  },
  {
    "id": "visual-design/visual-effects",
    "category": "visual-design",
    "title": "Visual effects",
    "summary": "```css"
  },
  {
    "id": "visual-design/visually-stable-font-fallbacks",
    "category": "visual-design",
    "title": "Visually Stable Font Fallbacks",
    "summary": "When web fonts load, they often replace a fal"
  },
  {
    "id": "visual-design/visually-stable-mixed-fonts",
    "category": "visual-design",
    "title": "Visually Stable Mixed Fonts",
    "summary": "When mixing different font families, for inst"
  },
  {
    "id": "visual-design/visually-texture-content",
    "category": "visual-design",
    "title": "Visually Texture Content",
    "summary": "To apply realistic weathering or texture patt"
  },
  {
    "id": "wasm/cpp-on-the-web",
    "category": "wasm",
    "title": "Compiling C and C++ to WebAssembly with Emscripten",
    "summary": "Use Emscripten (`emcc` and `em++`) to compile"
  },
  {
    "id": "webmcp/agentic-forms",
    "category": "webmcp",
    "title": "Agentic Forms",
    "summary": "The Declarative API transforms standard HTML "
  },
  {
    "id": "webmcp/agentic-javascript-tools",
    "category": "webmcp",
    "title": "Agentic JavaScript Tools",
    "summary": "The Imperative API uses `document.modelContex"
  },
  {
    "id": "webmcp/webmcp",
    "category": "webmcp",
    "title": "WebMCP",
    "summary": "WebMCP is a browser-native JavaScript API tha"
  },
];

const GUIDE_BY_ID = new Map(GUIDES.map((g) => [g.id, g]));

export function findGuide(id: string): GuideEntry | undefined {
  return GUIDE_BY_ID.get(id);
}
