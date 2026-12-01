import { FIRE_ORB_EVIDENCE_SAMPLES } from './math.ts';
import { ICE_STORM_EVIDENCE_SAMPLES } from './ice-storm.ts';
import { LIGHTNING_STRIKE_SAMPLES } from './lightning-strike.ts';

export type Timing={peakTime:number; samples:{time:number;label:string}[]};
export type Entry = { id:string; family:string; title:string; method:string; hypothesis:string; limits:string; hue:string; timing:Timing };
export const entries: Entry[] = [
 ['sigil-vector','結界 / Sigil','ベクター刻印','薄い発光リングと解析的な星形ポリゴン','遠距離でも詠唱の開始点が読める','線幅は低解像度で減衰','#8ec8ff'],
 ['sigil-ink','結界 / Sigil','墨のルーン','透明インク画像を重ねる芸術的ビットマップ','手描きの不均一さで儀式感を出す','素材依存・回転で輪郭が甘い','#bd9cff'],
 ['fire-orb','炎 / Fire','集束火球・全身炎','手の周囲の小火花を暖色の小球へ集めて凝縮し、二重炎を高速射出。着弾後は足元から二球の途切れた炎だけが全身を包む','集束→火球生成→凝縮→高速直線射出→足元着火→全身炎上を二球だけで明瞭に読み分ける','解析的な二球表面であり流体シミュレーションではない','#ff954f'],
 ['fire-flipbook','炎 / Fire','炎の壁','CC0 64コマを高さと奥行きの異なる火柱へ展開し、地割れ・火の粉・煙を重ねる','背丈を越える手描きの炎壁を矩形境界なしで保つ','主火炎はカメラ向きの面表現','#ffbc62'],
 ['lightning-branch','雷 / Lightning','狙撃落雷','敵の頭上から白芯と青紫の不規則な落雷を足元へ落とす。短い追撃と局所の折れ線・点状火花を有限に残す','頭上予兆→主落雷→暗い間→追撃を、実際の敵位置と上下方向で明瞭に読む','落雷経路と局所火花はSeed固定の試作で、物理シミュレーションではない','#b7e9ff'],
 ['lightning-cage','雷 / Lightning','雷檻','芯と淡い外光を持つ七本柱・拘束環・走査火花','敵を囲む立体範囲をどの視点でも読む','近接では線密度が高い','#d3b3ff'],
 ['ice-burst','氷 / Ice','局所凍結・破砕','術者の短い冷気の合図から敵の足元へ霜が付き、全身を濃い白濁氷が包んで静止し、同じ外殻と内氷が不規則に割れる','術者の冷気→足元からの凍結上昇→全身封氷→緊張した静止→高速の亀裂・破砕を読む','既存の訓練用ダミーへの局所演出であり、屈折・衝突・人物リグは簡略化','#a8f5ff'],
 ['ice-shatter','氷 / Ice','砕氷の尾','崩れる基部から大小の陰影付き破片と霜を時間差で飛ばす','破砕後も方向と素材感を残せる','破片衝突なし','#78b8ff'],
 ['heal-helix','回復 / Heal','回復螺旋','解析ヘリックス粒子','上昇と回復の方向性を両立','過剰に使うと画面を覆う','#8dffb4'],
 ['heal-petals','回復 / Heal','花弁の祈り','回転する花弁メッシュ','単なる緑粒子より固有性がある','花弁は平面表現','#d7ff9b'],
 ['portal-vortex','門 / Portal','深度渦','縦向きの同心円を奥行きに分散','奥へ吸い込む入口に見える','実際の屈折なし','#a475ff'],
 ['portal-runes','門 / Portal','軌道ルーン','縦向きの門を周回する抽象ルーン','開門の意図を示せる','文字は抽象記号','#e492ff'],
 ['shield-fresnel','盾 / Shield','フレネル盾','視線方向を使う半透明球面の縁発光','正面以外でも防壁の輪郭が残る','画面空間の屈折はない','#67d8ff'],
 ['shield-impact','盾 / Shield','衝撃波シールド','拡大する命中リング','ヒット位置を瞬時に伝える','連続ヒットは簡略化','#fff19c'],
 ['slash-ribbon','斬撃 / Slash','軌跡リボン','解析曲線に沿う帯メッシュ','速度と方向を面積で見せる','武器追従は未実装','#ff8ebf'],
 ['slash-ink','斬撃 / Slash','墨裂き','インク板と鋭角スパイク','和風の強い一撃に向く','半透明の並び順に注意','#ffdf9d'],
].map(([id,family,title,method,hypothesis,limits,hue]) => ({id,family,title,method,hypothesis,limits,hue,timing:timingFor(id)}));

// These are part of the recipe rather than an exporter convention: a short strike
// should be judged at its strike, while sustained spells get room to breathe.
function timingFor(id:string):Timing {
  const peakTime=({
    'fire-orb':.94,'fire-flipbook':1.05,'lightning-branch':.175,'lightning-cage':1.08,
    'ice-burst':1.20,'ice-shatter':1.12,'heal-helix':1.62,'heal-petals':1.48,
    'portal-vortex':1.5,'portal-runes':1.42,'shield-fresnel':1.1,'shield-impact':1.0,
    'slash-ribbon':.96,'slash-ink':1.02,'sigil-vector':1.2,'sigil-ink':1.28,
  } as Record<string,number>)[id] ?? 1.2;
  const samples={
    strike:[0,.42,.76,.94,1.08,1.34,1.82,3],
    fire:[0,.38,.72,1.04,1.28,1.56,2.08,3],
    ice:[0,.46,.82,1.08,1.22,1.52,2.06,3],
    ritual:[0,.38,.78,1.16,1.5,1.92,2.36,3],
  };
  const family=id.startsWith('fire')?'fire':id.startsWith('ice')?'ice':(id.startsWith('lightning')||id.startsWith('slash')||id==='shield-impact')?'strike':'ritual';
  const labels=['anticipation','gather','commit','release','peak','falloff','afterglow','clear'];
  const custom=({
    'fire-orb':FIRE_ORB_EVIDENCE_SAMPLES.map(([time])=>time),
    'fire-flipbook':[0,.2,.43,.6,1.05,1.65,2.35,3],
    'ice-burst':[...ICE_STORM_EVIDENCE_SAMPLES],
    'lightning-branch':[...LIGHTNING_STRIKE_SAMPLES],
    'ice-shatter':[0,.3,.8,1.0,1.08,1.5,2.1,3],
  } as Record<string,number[]>)[id];
  const customLabels=({
    'fire-orb':FIRE_ORB_EVIDENCE_SAMPLES.map(([,label])=>label),
    'fire-flipbook':['clear','fissure','heat gathers','columns rise','engulf','sustained wall','smoke mass','clear'],
    'ice-burst':['idle','caster gathers','cold knot','compression','cold cue','feet frost begins','cue fades','lower body frost','frost climbs','outer ice thickens','complete enclosure','frozen stillness','first cracks','cracks tense','pre-break','irregular break','inner ice reveals','fracture peak','retained ice falls','powder clears','late chips','clear','idle'],
    'lightning-branch':['idle','upper leader begins','upper leader','leader reaches head','pre-strike dark','main onset','main peak','local arcs and sparks','main release','dark gap','restrike','restrike release','clear','later clear','clear','idle'],
    'ice-shatter':['clear','compression','fracture warning','burst','shard launch','ballistic fall','frost tail','clear'],
  } as Record<string,string[]>)[id];
  const frames=(custom||samples[family]).map((time,n)=>({time,label:customLabels?.[n]||labels[n]||`beat ${n+1}`}));
  if(!frames.some(frame=>frame.time===peakTime)) frames.push({time:peakTime,label:'peak'});
  const unique=[...new Map(frames.map(frame=>[frame.time,frame])).values()];
  return {peakTime,samples:unique.sort((a,b)=>a.time-b.time)};
}
export const byId = (id:string) => entries.find((x) => x.id === id) ?? entries[0];
