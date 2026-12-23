// 指南库的只读索引。场景创作参考和上游网页实现指南共用稳定的文件标识。
// 来源：GoogleChrome/modern-web-guidance（Apache-2.0），指南全文已搬入工作区
// ~/workspace/creative-harness/guides/<分类>/<名>.md；本索引为外部库快照
// id 为相对路径。索引提供中文标题，网页指南的英文标题保留作搜索词。
// 用户不可在 Forma 内编辑。执行侧按任务包里的 path（guides/<id>.md）读全文。

export interface GuideEntry {
  id: string;
  category: string;
  title: string;
  summary: string;
  originalTitle?: string;
}

export { guideScope } from "../../shared/guide-scope";

export const GUIDES: GuideEntry[] = [
  {
    id: "scene/visual-focus",
    category: "构图",
    title: "用构图突出主角",
    summary: "用位置、留白、对比和视线确定观众先看哪里。适合主体突出、信息入场、道具特写。",
  },
  {
    id: "scene/shot-continuity",
    category: "镜头衔接",
    title: "切镜头时接住动作",
    summary: "用相同的动作、方向和画面位置接住上一镜。适合剪辑、场景过渡、视线和运动的衔接。",
  },
  {
    id: "scene/action-timing",
    category: "动作节奏",
    title: "动作先蓄力，再停稳",
    summary: "给动作准备、发力和停稳三个阶段。适合下拉、推拉、变形、回弹与其他动效。",
  },
  {
    id: "scene/press-play",
    category: "动效参考",
    title: "Press Play 动效",
    summary: "按场景需要选用音乐节奏、错峰回弹、镜头景深或阵列变形。仅供参考，保留原有动作和时长。",
  },
  {
    id: "scene/light-and-color",
    category: "光线与色彩",
    title: "用明暗分出前后层次",
    summary: "给主体、背景和次要元素分配明暗。适合色彩、色板、灯光、对比和层次规划。",
  },
  {
    id: "characters/public-sign-figure",
    category: "基础人物",
    title: "公共标志小人",
    summary: "用户提供的可复用人形。正面站姿、侧面站姿、侧面行走 SVG 与原始骨骼动画源码。",
  },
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
    "id": "css/animate-to-intrinsic-sizes",
    "category": "css",
    "title": "实现自动尺寸的过渡动画",
    "originalTitle": "Animate to Intrinsic Sizes",
    "summary": "Animating elements to dynamic sizes like `blo"
  },
  {
    "id": "css/atrule-support-conditionals",
    "category": "css",
    "title": "按浏览器支持情况应用 CSS",
    "originalTitle": "Conditionally Apply CSS Based on At-Rule Support",
    "summary": "Use `@supports at-rule(@<at-rule name>) {…}` "
  },
  {
    "id": "css/calculate-with-intrinsic-sizes",
    "category": "css",
    "title": "按内容固有尺寸计算大小",
    "originalTitle": "Calculate With Intrinsic Sizes",
    "summary": "`calc-size()` is a CSS function for performin"
  },
  {
    "id": "css/child-state-based-styling",
    "category": "css",
    "title": "根据子元素状态设置样式",
    "originalTitle": "Child State Based Styling",
    "summary": "Historically, CSS selectors could only traver"
  },
  {
    "id": "css/content-based-styling",
    "category": "css",
    "title": "根据内容设置样式",
    "originalTitle": "Content Based Styling",
    "summary": "Historically, applying different layouts to a"
  },
  {
    "id": "css/css-layout",
    "category": "css",
    "title": "CSS 布局与响应式设计",
    "originalTitle": "CSS Layouts and Responsive Design",
    "summary": "1. [1 Fundamentals](#1-fundamentals)"
  },
  {
    "id": "css/css",
    "category": "css",
    "title": "现代 CSS 架构",
    "originalTitle": "CSS: Modern Architecture",
    "summary": "These guidelines provide a high-density refer"
  },
  {
    "id": "css/design-token-reactivity",
    "category": "css",
    "title": "让设计变量随状态更新",
    "originalTitle": "Design Token Reactivity",
    "summary": "Often an author will need to make contextual "
  },
  {
    "id": "css/dynamic-sibling-styling",
    "category": "css",
    "title": "按同级元素的数量和位置设置样式",
    "originalTitle": "Styling siblings based on count and index",
    "summary": "Historically, applying unique styles to each "
  },
  {
    "id": "css/fluid-scaling",
    "category": "css",
    "title": "让尺寸平滑缩放",
    "originalTitle": "Fluid Scaling",
    "summary": "Fluid scaling allows components to adjust the"
  },
  {
    "id": "css/individual-transform-properties",
    "category": "css",
    "title": "单独控制位移、旋转和缩放",
    "originalTitle": "Individual Transform Properties",
    "summary": "The `transform` property allows you to apply "
  },
  {
    "id": "css/overflow-clipping-control",
    "category": "css",
    "title": "控制溢出内容的裁切",
    "originalTitle": "Overflow Clipping Control",
    "summary": "While `overflow: hidden` is a \"blunt instrume"
  },
  {
    "id": "css/reduce-style-repetition",
    "category": "css",
    "title": "用 CSS 函数复用样式",
    "originalTitle": "Reduce Style Repetition with CSS Functions",
    "summary": "Maintaining large stylesheets often leads to "
  },
  {
    "id": "css/responsive-design",
    "category": "css",
    "title": "响应式网页设计",
    "originalTitle": "Responsive design",
    "summary": "For the layout mechanics behind responsive UI"
  },
  {
    "id": "css/selector-atrule-combinations",
    "category": "css",
    "title": "组合 CSS 选择器和规则",
    "originalTitle": "Selector & @-rule Combinations",
    "summary": "We often need to combine filtering criteria o"
  },
  {
    "id": "css/size-aware-styling",
    "category": "css",
    "title": "让样式随容器尺寸变化",
    "originalTitle": "Size Aware Styling",
    "summary": "Size-aware styling allows components to chang"
  },
  {
    "id": "css/style-parent-with-has",
    "category": "css",
    "title": "字段无效时高亮所在表单组",
    "originalTitle": "Style a Form Group When a Field Is Invalid with :has()",
    "summary": "Often, an error state requires styling elemen"
  },
  {
    "id": "css/usage-aware-component-variations",
    "category": "css",
    "title": "让组件样式贴合用途",
    "originalTitle": "Semantic Component Adaptation",
    "summary": "Use style queries (`@container style()`) to t"
  },
  {
    "id": "forms/animated-select-picker",
    "category": "forms",
    "title": "给选择菜单加过渡动画",
    "originalTitle": "Animated Select Picker",
    "summary": "The customizable select API offers a declarat"
  },
  {
    "id": "forms/autofill-address-form",
    "category": "forms",
    "title": "让地址表单支持自动填充",
    "originalTitle": "Build an address form that follows best practice",
    "summary": "Create a form that makes it as easy as possib"
  },
  {
    "id": "forms/autofill-highlight-inputs",
    "category": "forms",
    "title": "自定义自动填充字段的样式",
    "originalTitle": "Customize the styling of autofilled form fields",
    "summary": "Use the CSS `:autofill` pseudo-class to repla"
  },
  {
    "id": "forms/autofill-payment-form",
    "category": "forms",
    "title": "让付款表单支持自动填充",
    "originalTitle": "Build a payment form that follows best practice",
    "summary": "Payment forms are the single most critical pa"
  },
  {
    "id": "forms/autofill-sign-in-form",
    "category": "forms",
    "title": "让登录表单支持自动填充",
    "originalTitle": "Build a sign-in form that follows best practice",
    "summary": "Use cross-platform browser features to build "
  },
  {
    "id": "forms/autofill-sign-up-form",
    "category": "forms",
    "title": "让注册表单支持自动填充",
    "originalTitle": "Build a sign-up form that follows best practice",
    "summary": "Use cross-platform browser features to build "
  },
  {
    "id": "forms/brand-consistent-forms",
    "category": "forms",
    "title": "让表单符合品牌风格",
    "originalTitle": "Brand-Consistent Forms",
    "summary": "Customizing standard HTML form elements like "
  },
  {
    "id": "forms/branded-select-styling",
    "category": "forms",
    "title": "让选择菜单符合品牌风格",
    "originalTitle": "Branded Select Styling",
    "summary": "The customizable select API offers a declarat"
  },
  {
    "id": "forms/custom-select-picker-layouts",
    "category": "forms",
    "title": "自定义选择菜单的布局",
    "originalTitle": "Custom Select Picker Layouts",
    "summary": "The CSS property `appearance: base-select` un"
  },
  {
    "id": "forms/form-fields-automatically-fit-contents",
    "category": "forms",
    "title": "让表单字段适应输入内容",
    "originalTitle": "Form Fields Automatically Fit Contents",
    "summary": "By default, form controls like `<input>`, `<t"
  },
  {
    "id": "forms/forms",
    "category": "forms",
    "title": "网页表单设计",
    "originalTitle": "Forms",
    "summary": "```html"
  },
  {
    "id": "forms/ime-safe-enter-submit",
    "category": "forms",
    "title": "避免中文输入过程中误按回车提交",
    "originalTitle": "IME-safe enter-to-submit",
    "summary": "Many chat interfaces submit their message whe"
  },
  {
    "id": "forms/required-field-feedback",
    "category": "forms",
    "title": "提示必填字段的填写状态",
    "originalTitle": "Required Field Feedback",
    "summary": "Marking required fields with an error state i"
  },
  {
    "id": "forms/rich-media-picker",
    "category": "forms",
    "title": "在选项中展示图片等媒体",
    "originalTitle": "Rich Media Picker (Customizable Select)",
    "summary": "The native `<select>` element was historicall"
  },
  {
    "id": "forms/select-menu-interaction",
    "category": "forms",
    "title": "选择菜单的交互",
    "originalTitle": "Select Menu Interaction",
    "summary": "For mandatory dropdowns (e.g., \"Choose a Coun"
  },
  {
    "id": "forms/slider",
    "category": "forms",
    "title": "让范围滑块符合品牌风格",
    "originalTitle": "Brand-Consistent Range Slider",
    "summary": "Use a labeled `<input type=\"range\">` rather t"
  },
  {
    "id": "forms/sms-otp-form",
    "category": "forms",
    "title": "短信验证码表单",
    "originalTitle": "SMS OTP form verification",
    "summary": "Delivering a one-time passcode (OTP) via SMS "
  },
  {
    "id": "forms/switch",
    "category": "forms",
    "title": "制作无障碍开关",
    "originalTitle": "Build Accessible Switch Controls",
    "summary": "Use the HTML `switch` attribute on `<input ty"
  },
  {
    "id": "forms/validate-input-after-interaction",
    "category": "forms",
    "title": "用户操作后再验证输入",
    "originalTitle": "Validate Input After Interaction",
    "summary": "Displaying validation errors the moment a use"
  },
  {
    "id": "html/accessible-web-components",
    "category": "html",
    "title": "制作无障碍网页组件",
    "originalTitle": "Accessible Web Components",
    "summary": "A shadow boundary changes how semantics and A"
  },
  {
    "id": "html/custom-elements",
    "category": "html",
    "title": "自定义网页元素",
    "originalTitle": "Custom Elements",
    "summary": "A custom element is a class registered agains"
  },
  {
    "id": "html/form-associated-custom-elements",
    "category": "html",
    "title": "让自定义元素参与表单提交",
    "originalTitle": "Form-Associated Custom Elements",
    "summary": "Do not fall back to a hidden `<input>` to sur"
  },
  {
    "id": "html/html",
    "category": "html",
    "title": "HTML 结构与语义",
    "originalTitle": "HTML",
    "summary": "1. Fundamental Semantics and Validation"
  },
  {
    "id": "html/prerendering-custom-elements",
    "category": "html",
    "title": "预渲染自定义元素",
    "originalTitle": "Pre-rendering custom elements",
    "summary": "Pre-rendering means shipping a custom element"
  },
  {
    "id": "html/shadow-dom",
    "category": "html",
    "title": "影子文档、模板与插槽",
    "originalTitle": "Shadow DOM, Templates & Slots",
    "summary": "A shadow root is an encapsulated DOM subtree "
  },
  {
    "id": "html/styling-web-components",
    "category": "html",
    "title": "给网页组件设置样式",
    "originalTitle": "Styling Web Components",
    "summary": "Shadow DOM is a style boundary: page rules do"
  },
  {
    "id": "html/web-components",
    "category": "html",
    "title": "网页组件入门",
    "originalTitle": "Web Components Orientation",
    "summary": "Web Components are Custom Elements, Shadow DO"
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
  {
    "id": "ui-atoms/carousel-slide-effects",
    "category": "ui-atoms",
    "title": "制作轮播切换效果",
    "originalTitle": "Build Carousel Slide Effects",
    "summary": "Carousel slide effects are a great way to add"
  },
  {
    "id": "ui-atoms/component-specific-light-dark-theme",
    "category": "ui-atoms",
    "title": "为单个组件设置浅色和深色主题",
    "originalTitle": "Component-specific light/dark themes",
    "summary": "While more commonly set on the root, the `col"
  },
  {
    "id": "ui-atoms/icons",
    "category": "ui-atoms",
    "title": "网页图标的使用与管理",
    "originalTitle": "Using and managing icons",
    "summary": "Icon storage and rendering are separate choic"
  },
  {
    "id": "ui-atoms/position-aware-tooltips",
    "category": "ui-atoms",
    "title": "让提示框随位置调整",
    "originalTitle": "Position Aware Tooltips",
    "summary": "When building tooltips or popovers with CSS A"
  },
  {
    "id": "ui-atoms/pull-to-reveal",
    "category": "ui-atoms",
    "title": "下拉显示内容",
    "originalTitle": "Pull to Reveal",
    "summary": "\"Pull to reveal\" is a UI pattern where conten"
  },
  {
    "id": "ui-atoms/responsive-table",
    "category": "ui-atoms",
    "title": "响应式表格",
    "originalTitle": "Responsive tables",
    "summary": "Large data tables often become unreadable on "
  },
  {
    "id": "ui-atoms/scroll-position-aware-elements",
    "category": "ui-atoms",
    "title": "让元素随滚动位置变化",
    "originalTitle": "Scroll Position Aware Elements",
    "summary": "Improve the user experience of floating butto"
  },
  {
    "id": "ui-atoms/scroll-progress-indicator",
    "category": "ui-atoms",
    "title": "制作滚动进度条",
    "originalTitle": "Build a Scroll Progress Indicator",
    "summary": "A scroll progress indicator is a common user "
  },
  {
    "id": "ui-atoms/scrollability-affordance-hints",
    "category": "ui-atoms",
    "title": "提示内容还可以滚动",
    "originalTitle": "Scrollability Affordance Hints",
    "summary": "Scrollability hints show users that a region "
  },
  {
    "id": "ui-atoms/shrinking-header-on-scroll",
    "category": "ui-atoms",
    "title": "页面滚动时缩小页眉",
    "originalTitle": "Shrinking header on scroll",
    "summary": "A shrinking header on scroll is a common UI p"
  },
  {
    "id": "ui-atoms/single-line-overflow",
    "category": "ui-atoms",
    "title": "处理单行文字溢出",
    "originalTitle": "Single-line text overflow",
    "summary": "Text that has to stay on one line (tab and ch"
  },
  {
    "id": "ui-atoms/state-aware-sticky-headers",
    "category": "ui-atoms",
    "title": "让吸顶标题随状态变化",
    "originalTitle": "State-Aware Sticky Headers",
    "summary": "Sticky headers are a common UI pattern, but t"
  },
  {
    "id": "ui-atoms/viewport-aware-dropdowns",
    "category": "ui-atoms",
    "title": "让下拉菜单适应可视区域",
    "originalTitle": "Viewport-Aware Dropdowns",
    "summary": "A revealed action panel or popover button gro"
  },
  {
    "id": "ui-behaviors/2d-panning",
    "category": "ui-behaviors",
    "title": "在二维画布上拖动平移",
    "originalTitle": "Two-Dimensional Panning",
    "summary": "When a user scrolls a two-dimensional scroll "
  },
  {
    "id": "ui-behaviors/anchor-positioning-tab-underline",
    "category": "ui-behaviors",
    "title": "定位标签页下划线",
    "originalTitle": "Anchor Positioning Tab Underline",
    "summary": "In a tab menu, provide a visual indicator sho"
  },
  {
    "id": "ui-behaviors/animate-element-entry-exit",
    "category": "ui-behaviors",
    "title": "制作元素入场和退场动画",
    "originalTitle": "Animate Element Entry and Exit",
    "summary": "In the past, CSS transitions could not animat"
  },
  {
    "id": "ui-behaviors/animate-to-from-top-layer",
    "category": "ui-behaviors",
    "title": "制作浮层出现和消失的动画",
    "originalTitle": "Animate Elements To and From Top Layer",
    "summary": "Elements that render in the \"top layer\" (like"
  },
  {
    "id": "ui-behaviors/carousel-snap-highlights",
    "category": "ui-behaviors",
    "title": "高亮轮播当前吸附的卡片",
    "originalTitle": "Carousel Snap Highlights",
    "summary": "Scroll-state container queries allow you to s"
  },
  {
    "id": "ui-behaviors/consistent-cross-document-transitions",
    "category": "ui-behaviors",
    "title": "统一网页之间的过渡效果",
    "originalTitle": "Consistent Cross-Document Transitions",
    "summary": "Cross-document view transitions animate eleme"
  },
  {
    "id": "ui-behaviors/cross-document-transitions",
    "category": "ui-behaviors",
    "title": "制作网页之间的切换动画",
    "originalTitle": "Cross-Document Transitions",
    "summary": "Cross-document view transitions allow you to "
  },
  {
    "id": "ui-behaviors/custom-button-actions",
    "category": "ui-behaviors",
    "title": "自定义按钮动作",
    "originalTitle": "Custom Button Actions",
    "summary": "The Invoker Commands API allows buttons to tr"
  },
  {
    "id": "ui-behaviors/declarative-dialog-popover-control",
    "category": "ui-behaviors",
    "title": "控制对话框和弹出层的开关",
    "originalTitle": "Declarative Dialog and Popover Control",
    "summary": "Use the Invoker Commands API to toggle the vi"
  },
  {
    "id": "ui-behaviors/directional-navigation-transitions",
    "category": "ui-behaviors",
    "title": "按导航方向切换页面",
    "originalTitle": "Directional Navigation Transitions",
    "summary": "Single Page Applications (SPAs) provide the a"
  },
  {
    "id": "ui-behaviors/drag-and-drop",
    "category": "ui-behaviors",
    "title": "拖放调整项目顺序",
    "originalTitle": "Rearrange Items with Drag and Drop",
    "summary": "Add reordering to an existing list or row, ve"
  },
  {
    "id": "ui-behaviors/drag",
    "category": "ui-behaviors",
    "title": "制作可拖动元素",
    "originalTitle": "Build a Draggable Element",
    "summary": "Add dragging to an existing floating element "
  },
  {
    "id": "ui-behaviors/dynamic-sibling-animations",
    "category": "ui-behaviors",
    "title": "让多个元素错开播放动画",
    "originalTitle": "Creating a stagger animation",
    "summary": "Stagger animations provide an interesting eff"
  },
  {
    "id": "ui-behaviors/dynamic-sort",
    "category": "ui-behaviors",
    "title": "用户调整列表顺序时更新排序",
    "originalTitle": "Handling dynamic user-triggered changes to sort order",
    "summary": "Use this pattern when a user action reorders "
  },
  {
    "id": "ui-behaviors/group-element-transitions",
    "category": "ui-behaviors",
    "title": "让卡片增删和重排平滑过渡",
    "originalTitle": "Smoothly rearrange cards, lists, and groups of elements on add, remove, or reorder",
    "summary": "As items are added or removed from a list, or"
  },
  {
    "id": "ui-behaviors/highlight-text-ranges",
    "category": "ui-behaviors",
    "title": "高亮选中的文字",
    "originalTitle": "Highlight Text Ranges",
    "summary": "The CSS Custom Highlight API lets you style a"
  },
  {
    "id": "ui-behaviors/interactive-content-reveal",
    "category": "ui-behaviors",
    "title": "通过交互显示内容",
    "originalTitle": "Interactive Content Reveal",
    "summary": "Add performant, interactive reveal effects to"
  },
  {
    "id": "ui-behaviors/interest-triggered-action-previews",
    "category": "ui-behaviors",
    "title": "用户关注时显示操作预览",
    "originalTitle": "Interest Triggered Action Previews",
    "summary": "It can be beneficial to provide users a previ"
  },
  {
    "id": "ui-behaviors/interest-triggered-tooltips",
    "category": "ui-behaviors",
    "title": "悬停时显示提示",
    "originalTitle": "Show a tooltip when hovering",
    "summary": "Users expect to see additional related inform"
  },
  {
    "id": "ui-behaviors/light-dismiss-a-dialog",
    "category": "ui-behaviors",
    "title": "点击空白处关闭对话框",
    "originalTitle": "Light-Dismiss a Dialog",
    "summary": "Modern modal dialogs often support \"light-dis"
  },
  {
    "id": "ui-behaviors/motion",
    "category": "ui-behaviors",
    "title": "网页动效设计",
    "originalTitle": "Motion",
    "summary": "```css"
  },
  {
    "id": "ui-behaviors/move-dom-element-without-losing-state",
    "category": "ui-behaviors",
    "title": "移动网页元素时保留状态",
    "originalTitle": "Move DOM Element Without Losing State",
    "summary": "When reparenting DOM elements using tradition"
  },
  {
    "id": "ui-behaviors/parallax-scroll-effects",
    "category": "ui-behaviors",
    "title": "制作视差滚动效果",
    "originalTitle": "Build a Parallax Effect on Scroll",
    "summary": "A parallax effect on scroll is a visual techn"
  },
  {
    "id": "ui-behaviors/persistent-top-layer-ui",
    "category": "ui-behaviors",
    "title": "让界面元素持续显示在顶层",
    "originalTitle": "Persistent Top Layer UI",
    "summary": "When moving an open `<dialog>`, `popover`, or"
  },
  {
    "id": "ui-behaviors/physics-based-easing",
    "category": "ui-behaviors",
    "title": "用物理规律控制动画缓动",
    "originalTitle": "Physics Based Easing",
    "summary": "Traditional CSS easing functions like `ease-i"
  },
  {
    "id": "ui-behaviors/platform-controls-dismiss-dialog",
    "category": "ui-behaviors",
    "title": "用系统操作关闭对话框",
    "originalTitle": "Platform Controls Dismiss Dialog",
    "summary": "When a modal dialog is open, users expect to "
  },
  {
    "id": "ui-behaviors/prevent-page-scroll-under-modal-dialog",
    "category": "ui-behaviors",
    "title": "弹窗开启时锁定背景滚动",
    "originalTitle": "Prevent the Page Underneath a Modal Dialog from Scrolling",
    "summary": "When a `<dialog>` element is opened as a moda"
  },
  {
    "id": "ui-behaviors/same-document-transitions",
    "category": "ui-behaviors",
    "title": "制作同一页面内的切换动画",
    "originalTitle": "Same Document Transitions",
    "summary": "Web sites often provide multiple views of an "
  },
  {
    "id": "ui-behaviors/scoped-component-transitions",
    "category": "ui-behaviors",
    "title": "让过渡动画只影响指定组件",
    "originalTitle": "Scoped Component Transitions",
    "summary": "Starting a view transition with `document.sta"
  },
  {
    "id": "ui-behaviors/scroll-completion-effects",
    "category": "ui-behaviors",
    "title": "滚动完成后播放效果",
    "originalTitle": "Triggering Effects After Programmatic Scrolling Completes",
    "summary": "When programmatically scrolling to a section "
  },
  {
    "id": "ui-behaviors/scroll-entry-exit-effects",
    "category": "ui-behaviors",
    "title": "随滚动触发元素入场和退场",
    "originalTitle": "Add entry and exit effects to elements as they enter or exit the scrollport",
    "summary": "Entry and exit effects are animations that ar"
  },
  {
    "id": "ui-behaviors/scroll-snap-realtime-feedback",
    "category": "ui-behaviors",
    "title": "实时显示滚动吸附的位置",
    "originalTitle": "Scroll Snap Real-Time Feedback",
    "summary": "Users expect immediate visual feedback when i"
  },
  {
    "id": "ui-behaviors/scroll-snap-state-sync",
    "category": "ui-behaviors",
    "title": "同步滚动吸附状态",
    "originalTitle": "Scroll Snap State Sync",
    "summary": "Synchronizing UI state with a scrollable cont"
  },
  {
    "id": "ui-behaviors/scroll-target-on-load",
    "category": "ui-behaviors",
    "title": "页面打开时滚动到指定位置",
    "originalTitle": "Set a scroll target for the initial render",
    "summary": "The CSS property `scroll-initial-target` offe"
  },
  {
    "id": "ui-behaviors/scrollytelling",
    "category": "ui-behaviors",
    "title": "用滚动推进故事",
    "originalTitle": "Scrollytelling",
    "summary": "Scrollytelling is a popular technique used to"
  },
  {
    "id": "ui-behaviors/search-hidden-content",
    "category": "ui-behaviors",
    "title": "让搜索能找到折叠内容",
    "originalTitle": "Search hidden content",
    "summary": "Web interfaces often hide content from view t"
  },
  {
    "id": "ui-behaviors/sortable-table",
    "category": "ui-behaviors",
    "title": "让表格支持排序",
    "originalTitle": "Sortable Table",
    "summary": "Use this pattern to let users sort a data tab"
  },
  {
    "id": "ui-behaviors/spatial-navigation",
    "category": "ui-behaviors",
    "title": "用方向键在界面上移动焦点",
    "originalTitle": "Spatial Navigation (Directional Keypad Focus)",
    "summary": "Directional focus navigation (using arrow key"
  },
  {
    "id": "ui-behaviors/swipe-to-remove",
    "category": "ui-behaviors",
    "title": "滑动移除项目",
    "originalTitle": "Swipe to remove",
    "summary": "Swipe-to-remove patterns are common in mobile"
  },
  {
    "id": "ui-behaviors/swipe-to-reveal",
    "category": "ui-behaviors",
    "title": "滑动显示操作",
    "originalTitle": "Swipe to reveal",
    "summary": "Swipe-to-reveal patterns let users slide a fo"
  },
  {
    "id": "ui-components/accordion",
    "category": "ui-components",
    "title": "可折叠的内容分组",
    "originalTitle": "Accordion",
    "summary": "Build accordions from a set of adjacent `deta"
  },
  {
    "id": "ui-components/app-menus",
    "category": "ui-components",
    "title": "制作应用菜单栏",
    "originalTitle": "Build an application menu bar",
    "summary": "An application menu bar (File, Edit, View, He"
  },
  {
    "id": "ui-components/breadcrumbs",
    "category": "ui-components",
    "title": "制作面包屑导航",
    "originalTitle": "Build breadcrumbs",
    "summary": "Breadcrumbs show where the user is in a site "
  },
  {
    "id": "ui-components/card",
    "category": "ui-components",
    "title": "制作卡片",
    "originalTitle": "Build a Card",
    "summary": "A card groups one related piece of content or"
  },
  {
    "id": "ui-components/carousel",
    "category": "ui-components",
    "title": "制作轮播",
    "originalTitle": "Build a carousel",
    "summary": "Build a carousel for a finite set of related "
  },
  {
    "id": "ui-components/checkbox",
    "category": "ui-components",
    "title": "设置复选框的样式",
    "originalTitle": "Styling Checkboxes",
    "summary": "Use semantic, accessible HTML with each check"
  },
  {
    "id": "ui-components/copy-button",
    "category": "ui-components",
    "title": "制作复制按钮",
    "originalTitle": "Copy button",
    "summary": "Build a button that copies the text of anothe"
  },
  {
    "id": "ui-components/dark-mode-toggle",
    "category": "ui-components",
    "title": "制作深色模式切换器",
    "originalTitle": "Dark mode toggles",
    "summary": "A dark mode toggle lets users override the sy"
  },
  {
    "id": "ui-components/dialog",
    "category": "ui-components",
    "title": "制作对话框",
    "originalTitle": "Dialog",
    "summary": "Use the native `<dialog>` element for modal a"
  },
  {
    "id": "ui-components/hovercard",
    "category": "ui-components",
    "title": "制作悬停信息卡",
    "originalTitle": "Build an interactive hovercard",
    "summary": "Hovercards provide an interactive preview of "
  },
  {
    "id": "ui-components/menu",
    "category": "ui-components",
    "title": "制作弹出菜单",
    "originalTitle": "Build a popup menu",
    "summary": "This guide covers one popup menu: a list of c"
  },
  {
    "id": "ui-components/navbar",
    "category": "ui-components",
    "title": "制作响应式导航栏",
    "originalTitle": "Responsive Site Navigation",
    "summary": "Build a site navigation bar that uses one sem"
  },
  {
    "id": "ui-components/navigation-drawer",
    "category": "ui-components",
    "title": "制作抽屉式导航",
    "originalTitle": "Navigation Drawer",
    "summary": "A navigation drawer is a panel that slides in"
  },
  {
    "id": "ui-components/persistent-app-tours",
    "category": "ui-components",
    "title": "保留应用引导进度",
    "originalTitle": "Creating Persistent App Tours",
    "summary": "Onboarding tours require overlays that persis"
  },
  {
    "id": "ui-components/persistent-toast-notifications",
    "category": "ui-components",
    "title": "保留需要查看的通知",
    "originalTitle": "Creating Toast Notifications",
    "summary": "Toast notifications are transient status mess"
  },
  {
    "id": "ui-components/progress-ring",
    "category": "ui-components",
    "title": "制作环形进度指示",
    "originalTitle": "Progress ring",
    "summary": "A progress ring (or circular progress bar) pr"
  },
  {
    "id": "ui-components/progress",
    "category": "ui-components",
    "title": "制作进度条",
    "originalTitle": "Build a Styled Progress Bar",
    "summary": "The `<progress>` element is the semantic way "
  },
  {
    "id": "ui-components/scrollspy",
    "category": "ui-components",
    "title": "跟随滚动更新导航位置",
    "originalTitle": "Build a Scrollspy Navigation",
    "summary": "A scrollspy navigation is a common UI pattern"
  },
  {
    "id": "ui-components/spinner",
    "category": "ui-components",
    "title": "制作加载指示器",
    "originalTitle": "Loading spinner",
    "summary": "A loading spinner (or activity indicator) inf"
  },
  {
    "id": "ui-components/stack-drill-down",
    "category": "ui-components",
    "title": "制作逐层下钻的视图",
    "originalTitle": "Stack Drill Down",
    "summary": "A stack drill-down is a hierarchical navigati"
  },
  {
    "id": "ui-components/tabs",
    "category": "ui-components",
    "title": "制作标签页",
    "originalTitle": "Tabbed interfaces",
    "summary": "Instead of manually implementing a roving tab"
  },
  {
    "id": "ui-components/toolbar",
    "category": "ui-components",
    "title": "制作工具栏",
    "originalTitle": "Build a toolbar",
    "summary": "A toolbar groups related controls (formatting"
  },
  {
    "id": "user-experience/content-first-noise-reduction",
    "category": "user-experience",
    "title": "突出内容，减少视觉干扰",
    "originalTitle": "Maximize content and reduce noise",
    "summary": "Users come for the content. Keep the page fra"
  },
  {
    "id": "user-experience/form-factor-adaptation",
    "category": "user-experience",
    "title": "让界面适配不同屏幕和设备",
    "originalTitle": "Adapt to the form factor",
    "summary": "The same interface runs on phones, laptops, a"
  },
  {
    "id": "user-experience/natural-interactions",
    "category": "user-experience",
    "title": "设计符合直觉的交互",
    "originalTitle": "Implement natural interactions",
    "summary": "Interfaces feel natural when every input gets"
  },
  {
    "id": "visual-design/adapt-scrollbar-to-contrast-preferences",
    "category": "visual-design",
    "title": "让滚动条适应高对比度设置",
    "originalTitle": "Adapt scrollbar to high-contrast preferences",
    "summary": "Users who enable high-contrast modes in their"
  },
  {
    "id": "visual-design/apply-webgl-shaders",
    "category": "visual-design",
    "title": "给网页内容应用 WebGL 着色效果",
    "originalTitle": "Apply WebGL shaders to HTML content",
    "summary": "WebGL shaders provide powerful GPU-accelerate"
  },
  {
    "id": "visual-design/browser-ui-theming",
    "category": "visual-design",
    "title": "设置浏览器原生控件的主题",
    "originalTitle": "Theming browser-generated UI",
    "summary": "Most browser-generated UI can be customized t"
  },
  {
    "id": "visual-design/color",
    "category": "visual-design",
    "title": "网页配色",
    "originalTitle": "Color",
    "summary": "**Don't use color alone to indicate the prese"
  },
  {
    "id": "visual-design/complex-shapes",
    "category": "visual-design",
    "title": "制作复杂图形",
    "originalTitle": "Complex Shapes",
    "summary": "To clip elements to complex, free-form shapes"
  },
  {
    "id": "visual-design/contrast-color",
    "category": "visual-design",
    "title": "让文字在变化的背景上清晰可读",
    "originalTitle": "Ensure text readability with dynamic background colors",
    "summary": "When building reusable UI components (like ba"
  },
  {
    "id": "visual-design/custom-text-decorations",
    "category": "visual-design",
    "title": "自定义文字装饰",
    "originalTitle": "Custom text decorations",
    "summary": "Use the native `text-decoration` properties t"
  },
  {
    "id": "visual-design/customize-scrollbar-color-and-thickness",
    "category": "visual-design",
    "title": "自定义滚动条的颜色和宽度",
    "originalTitle": "Customize the color or thickness of a scrollbar",
    "summary": "You can customize the appearance of scrollbar"
  },
  {
    "id": "visual-design/dark-mode",
    "category": "visual-design",
    "title": "深色模式设计",
    "originalTitle": "Dark mode",
    "summary": "The `color-scheme` property indicates which c"
  },
  {
    "id": "visual-design/equal-width-text-lines",
    "category": "visual-design",
    "title": "让多行文字宽度均衡",
    "originalTitle": "Equal-Width Text Lines",
    "summary": "Poster-style lockups where each line is scale"
  },
  {
    "id": "visual-design/export-html-media-from-canvas",
    "category": "visual-design",
    "title": "从网页画布导出媒体",
    "originalTitle": "Export HTML content from canvas",
    "summary": "Web applications frequently need to capture a"
  },
  {
    "id": "visual-design/expose-canvas-content-to-browser-features",
    "category": "visual-design",
    "title": "让浏览器识别画布内容",
    "originalTitle": "Expose canvas content to browser features",
    "summary": "Regular `<canvas>` content is not exposed to "
  },
  {
    "id": "visual-design/improve-text-layout-and-legibility",
    "category": "visual-design",
    "title": "改善文字排版和可读性",
    "originalTitle": "Improve Text Layout and Legibility",
    "summary": "The layout of text, particularly at the ends "
  },
  {
    "id": "visual-design/interactive-content-in-3d-scenes",
    "category": "visual-design",
    "title": "在三维场景中加入可交互网页内容",
    "originalTitle": "Enable interactive HTML content in 3D scenes",
    "summary": "The HTML-in-Canvas API allows rendering real "
  },
  {
    "id": "visual-design/precise-text-alignment",
    "category": "visual-design",
    "title": "精确对齐文字",
    "originalTitle": "Precise Text Alignment",
    "summary": "Browsers automatically add extra whitespace a"
  },
  {
    "id": "visual-design/shaped-cutouts",
    "category": "visual-design",
    "title": "制作异形镂空",
    "originalTitle": "Shaped Cutouts",
    "summary": "CSS Masking allows you to clip an element to "
  },
  {
    "id": "visual-design/soft-edge-content-fade",
    "category": "visual-design",
    "title": "让内容边缘柔和淡出",
    "originalTitle": "Soft Edge Content Fade",
    "summary": "To apply a transparency gradient to the edges"
  },
  {
    "id": "visual-design/typography",
    "category": "visual-design",
    "title": "字体与文字排版",
    "originalTitle": "Typography",
    "summary": "```css"
  },
  {
    "id": "visual-design/visual-effects",
    "category": "visual-design",
    "title": "网页视觉效果",
    "originalTitle": "Visual effects",
    "summary": "```css"
  },
  {
    "id": "visual-design/visually-stable-font-fallbacks",
    "category": "visual-design",
    "title": "切换备用字体时保持版面稳定",
    "originalTitle": "Visually Stable Font Fallbacks",
    "summary": "When web fonts load, they often replace a fal"
  },
  {
    "id": "visual-design/visually-stable-mixed-fonts",
    "category": "visual-design",
    "title": "混用多种字体时保持版面稳定",
    "originalTitle": "Visually Stable Mixed Fonts",
    "summary": "When mixing different font families, for inst"
  },
  {
    "id": "visual-design/visually-texture-content",
    "category": "visual-design",
    "title": "为内容增加纹理",
    "originalTitle": "Visually Texture Content",
    "summary": "To apply realistic weathering or texture patt"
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

const GUIDE_BY_ID = new Map(GUIDES.map((g) => [g.id, g]));

export function findGuide(id: string): GuideEntry | undefined {
  return GUIDE_BY_ID.get(id);
}
