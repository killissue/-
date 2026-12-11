"""Request the Director pre-render gate before opening an encoder or writing output."""
import json
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

_MESSAGES = {
    "stale_graph": "冻结图谱已变",
    "invalid_range": "登记帧段无效",
    "ambiguous_object": "同一对象在同一帧重复登记",
    "unsupported_relation": "渲染器不支持该关系",
    "missing_object": "缺少对象",
    "missing_anchor": "缺少锚点",
}

def require_render_ready(endpoint, run_id, contract, supports, objects):
    url = urlsplit(endpoint)
    if (url.scheme != "http" or url.hostname not in ("127.0.0.1", "localhost", "::1")
            or url.username is not None or url.path not in ("", "/") or url.query or url.fragment):
        raise ValueError("预检必须使用本机导演台 HTTP 地址")
    args = dict(phase="preflight",run_id=run_id,scene_id=contract["scene_id"],
                renderer_inventory=dict(digest=contract["digest"],supports=supports,objects=objects))
    req = Request(endpoint.rstrip("/")+"/actions",
                  data=json.dumps(dict(action="reviewRenderRelationAttempt",args=args)).encode(),
                  headers={"Content-Type":"application/json"})
    try:
        with urlopen(req,timeout=10) as reply:
            response=json.load(reply)
    except HTTPError as exc:
        message=json.loads(exc.read()).get("error","请求未获准")
        raise ValueError(f"渲染预检失败：{message}") from exc
    except URLError as exc:
        raise ValueError("渲染预检失败：未连接到本机导演台") from exc
    if not response.get("ok"):
        raise ValueError("渲染预检失败："+str(response.get("error","无回执")))
    verdict=response["data"].get("render_readiness")
    if not verdict or verdict["status"]!="ready":
        items=[] if not verdict else verdict["issues"]
        details=[]
        for i in items:
            key="/".join(i[k] for k in ("scene_id","relation_id","object_id","anchor") if k in i)
            span=f" [帧 {i['start_frame']}, {i['end_frame']})" if "start_frame" in i else ""
            details.append(f"{key}：{_MESSAGES.get(i['code'],i['code'])}{span}")
        raise ValueError("渲染预检未通过："+("；".join(details) or "工作台未返回能力核验结果"))
    return verdict
