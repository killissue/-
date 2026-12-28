import type { GuideEntry } from "./types";

// 界面行为、组件、视觉与表单实现指南。
export const UI_GUIDES: GuideEntry[] = [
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
];
