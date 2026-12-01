import {readFile,writeFile,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve(import.meta.dirname,'..'),dir=resolve(root,'results/round-013');
const read=async p=>JSON.parse(await readFile(resolve(root,p),'utf8'));
const [evidence,baseline,review]=await Promise.all([read('results/round-013/evidence.json'),read('results/round-012/evidence.json'),read('results/round-013/review.json')]);
const ice=evidence.entries.find(x=>x.id==='ice-burst'),old=baseline.entries.find(x=>x.id==='ice-burst');
assert.equal(ice.motionSamples.length,25);assert.equal(ice.peakTime,1);
const shot=t=>{const s=ice.motionSamples.find(s=>s.time===t);assert.ok(s,`missing ice time ${t}`);return s;};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fig=(file,label)=>`<figure><a href="${esc(file)}"><img src="${esc(file)}" alt="${esc(label)}" loading="lazy"></a><figcaption>${esc(label)}</figcaption></figure>`;
const css=(await readFile(resolve(root,'results/round-012/index.html'),'utf8')).match(/<style>([\s\S]+?)<\/style>/)[1];
const times=[.08,.2,.49,.56,.608,.68,.8,1,1.25,1.65,2.25];
const frames=times.map(time=>({time,file:shot(time).file,label:shot(time).label}));
const rejected=(review.rejected??[]).map(x=>`<h3>${esc(x.title)}</h3><p>${esc(x.reason)}</p><div class="pair">${(x.images??[]).map(y=>fig(y.file,y.label)).join('')}</div>`).join('');
const html=`<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>凍刃の嵐を、撃ち込む — 魔法VFX研究 第13版</title><style>${css}:root{--bg:#071019;--hot:#a7eaff}button[aria-pressed="true"]{border-color:#a7eaff;background:#18384b;color:#effcff}.single{max-width:900px;margin:auto}.eyebrow{color:#a7eaff}</style><main>
<header><p class="eyebrow">TENSEI MAGIC LAB / ICE GALE / ROUND 013</p><h1>凍刃の嵐を、撃ち込む。</h1><p class="lead">${esc(review.summary)}</p><p><a class="button" href="viewer.html#ice-burst">この版を3Dで再生</a> · <a href="../../index.html#ice-burst">最新カタログ</a> · <a href="../round-012/index.html">火球からの教訓</a></p><div class="hero">${fig(shot(.2).file,'手元へ集め、氷核を生成 / 0.20秒')}${fig(shot(1).file,'敵へ吹き付ける凍刃の嵐 / 1.00秒')}</div></header>
<section><h2>静かな集束から、逃げ場のない突風へ</h2><p>${esc(review.story)}</p><p>${esc(review.formation)}</p><p>${esc(review.strike)}</p><p>${esc(review.storm)}</p></section>
<section><h2>出来事の順と、速度を見る</h2><div class="controls">${times.map(t=>`<button data-time="${t}" aria-pressed="${t===1}">${t.toFixed(t===.608?3:2)}秒</button>`).join('')}</div><div class="single" id="ice-study">${fig(shot(1).file,'凍刃の嵐 / 1.00秒')}</div><p class="small">記録画像の切り替えです。高速射出と吹き付ける動きは3D再生で確認できます。</p></section>
<section><h2>地面からの氷槍から、撃ち込む氷嵐へ</h2><div class="pair">${fig('../round-012/'+old.thumbnailCapture.file,'前回：氷槍の見せ場 / 1.18秒')}${fig(ice.thumbnailCapture.file,'今回：氷嵐の見せ場 / 1.00秒')}</div><p class="small">演出の構成を変更したため、それぞれの見せ場の時刻を比べています。</p><div class="pair">${fig('../round-012/'+old.sideCapture.file,'前回：Side / 1.25秒')}${fig(ice.sideCapture.file,'今回：Side / 1.25秒')}</div></section>
${rejected?`<details><summary>途中の候補と修正</summary>${rejected}</details>`:''}
<section><h2>観察と検証</h2><p>${esc(review.observation)}</p><p>${esc(review.validation)}</p><p class="notice">${esc(review.limits)}</p><p><a href="other-recipes-checks.json">氷の構造と他15種の検査</a> · <a href="archive-checks.json">269画像・再現性・復元</a> · <a href="native-controls.json">実ブラウザでの確認</a> · <a href="decision.json">採否</a> · <a href="source/README.md">描画ソース</a> · <a href="../round-013-plan.json">着手前の計画</a></p></section>
<details><summary>氷の全25時刻と検証記録</summary><div class="frames">${ice.motionSamples.map(s=>fig(s.file,`${s.time.toFixed(3)}秒 / ${s.label}`)).join('')}</div><pre>${esc(JSON.stringify(review.checks,null,2))}</pre></details><footer>独自のプロシージャル表現による攻撃魔法の試作です。氷以外の15種は前版の描画を維持しています。</footer></main><script>
const frames=${JSON.stringify(frames)},host=document.querySelector('#ice-study');for(const b of document.querySelectorAll('[data-time]'))b.onclick=()=>{const s=frames.find(s=>s.time===Number(b.dataset.time)),label=s.time.toFixed(s.time===.608?3:2)+'秒 / '+s.label;host.querySelector('a').href=s.file;host.querySelector('img').src=s.file;host.querySelector('img').alt=label;host.querySelector('figcaption').textContent=label;for(const x of document.querySelectorAll('[data-time]'))x.setAttribute('aria-pressed',String(x===b));};
</script></html>`;
for(const m of html.matchAll(/(?:href|src)="([^"#]+)(?:#[^"]*)?"/g)){if(/^(https?:|data:)/.test(m[1])||m[1]==='archive-checks.json')continue;await stat(resolve(dir,m[1]));}
await writeFile(resolve(dir,'index.html'),html);console.log('round-013: ice25 times, old/new peak and Side comparisons');
