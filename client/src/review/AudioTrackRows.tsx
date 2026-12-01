import { audioLanes, type ReviewAudioClip, type ReviewAudioTrack } from "../../../shared/review-audio";
import { timecode } from "./model";

export type AudioRowModel = {
  status:"tracks"|"loading"|"silent"|"unavailable"|"empty";
  tracks: ReviewAudioTrack[];
  fallbackMix?:true;
  cues: {id:string;label:string;frame:number;preview_ref?:string}[];
};
export type PickedAudio = {
  key:string;label:string;frame:number;end?:number;preview_ref?:string;kind:"clip"|"cue"; track_id?:string;clip_id?:string;
};
const stateText = {
  loading:"正在读取成片音轨…", silent:"这份视频没有音轨。", unavailable:"无法读取这份成片的音轨信息。",
  empty:"选择一个已交付的视频后查看音轨。",
} as const;

export function AudioTrackRows({model,frame,total,fps,selected,linked,clipNotes,pick}:
  {model:AudioRowModel; frame:number; total:number; fps:number; selected:string|null;
    pick:(item:PickedAudio)=>void; linked?:string;clipNotes:ReadonlyMap<string,number>}) {
  if (model.status!=="tracks") return (
    <div className="review-track-row"><span className="review-track-label">音频</span>
      <p role="status" className="review-audio-empty">{stateText[model.status]}</p>
    </div>);
  const wave = (clip: ReviewAudioClip) => clip.peaks ? (
    <svg viewBox="0 0 120 26" preserveAspectRatio="none" aria-hidden="true">
      {clip.peaks.map((peak,i)=><line key={i} x1={(i+.5)*120/clip.peaks!.length} x2={(i+.5)*120/clip.peaks!.length}
        y1={13-peak*12} y2={13+peak*12} />)}
    </svg>) : null;
  return <div role="group" aria-label="批次音轨">
    {model.tracks.map(track=>{
      const {placed,lanes}=audioLanes(track.clips);
      return <div className="review-track-row" role="group" aria-label={track.label} key={track.id}>
        <span className="review-track-label" title={track.label}>{track.label}</span>
        <div className="review-sound-track" style={{minHeight:lanes*27+5}}>
          {placed.map(({clip,lane})=>{
            const key=track.id+":"+clip.id;
            const ends=clip.end_frame;
            const count=clipNotes.get(key)??0;
            const specific=!model.fallbackMix;

            return <button className={`review-sound-clip is-${track.kind}`} type="button" key={clip.id}
              aria-label={`${clip.label}，第 ${clip.start_frame} 至 ${ends-1} 帧${count ? `，${count} 条音频批注` : ""}`}
              data-note-selected={linked===key || undefined} aria-pressed={selected===key} title={`${clip.label} · ${timecode(clip.start_frame,fps)} 至 ${timecode(ends,fps)}`}
              style={{left:`${clip.start_frame/total*100}%`,width:`${(ends-clip.start_frame)/total*100}%`,top:3+lane*27}}
              onClick={()=>pick({key,label:clip.label,frame:clip.start_frame,end:ends,preview_ref:clip.preview_ref,kind:"clip",...(specific ? {track_id:track.id,clip_id:clip.id} : {})})}>
              {wave(clip)}<span>{clip.label}</span>{count ? <b className="review-sound-note-count" aria-hidden="true">{count}</b> : null}
            </button>;
          })}
          <span className="review-track-playhead" style={{left:`${frame/total*100}%`}} aria-hidden="true"/>
        </div>
      </div>;
    })}
    {model.cues.length ? <div className="review-track-row">
      <span className="review-track-label">声画点</span>
      <div className="review-sound-track review-audio-cues">
        {model.cues.map(cue=><button type="button" className="review-audio-cue"
          aria-label={`定位声画标记 ${cue.label}，第 ${cue.frame} 帧`} title={cue.label}
          aria-pressed={selected==="cue:"+cue.id} key={cue.id}
          style={{left:`${cue.frame/total*100}%`}} onClick={()=>pick({key:"cue:"+cue.id,label:cue.label,frame:cue.frame,preview_ref:cue.preview_ref,kind:"cue"})}>◆</button>)}
        <span className="review-track-playhead" style={{left:`${frame/total*100}%`}} aria-hidden="true"/>
      </div>
    </div>:null}
  </div>;
}
