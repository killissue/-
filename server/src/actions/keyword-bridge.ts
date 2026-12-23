import { defineAction } from "../../../runtime/actions";
import { keywordBridgeRequest, keywordBridgeResponse, queryKeywordBridge } from "./lib/keyword-bridge";

export const keywordBridgeActions={
  inspectResourceKeywords:defineAction({
    description:"本地词表桥接（只读）：不给 terms 时推荐有真实来源的候选词；AI 自主选择或扩展 terms（最多16），一次返回各词分域命中数、零命中的文字近词、组合查询首屏证据。可传 project_id、goal（当前镜头意图）、scopes、known_revision，不自动选工具或引用资料。",
    request:keywordBridgeRequest,
    response:keywordBridgeResponse,
    handler:queryKeywordBridge,
  }),
};
