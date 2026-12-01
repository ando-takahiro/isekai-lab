import {readFile,writeFile,stat} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve(import.meta.dirname,'..'),dir=resolve(root,'results/round-011');
const read=async p=>JSON.parse(await readFile(resolve(root,p),'utf8'));
const [evidence,baseline,review]=await Promise.all([read('results/round-011/evidence.json'),read('results/round-010/evidence.json'),read('results/round-011/review.json')]);
const fire=evidence.entries.find(x=>x.id==='fire-orb'),old=baseline.entries.find(x=>x.id==='fire-orb');
const shot=(entry,t)=>{const x=entry.motionSamples.find(s=>s.time===t);assert.ok(x,`missing ${t}`);return x;};
assert.equal(fire.motionSamples.length,25);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fig=(path,label,detail=false)=>`<figure><a href="${esc(path)}">${detail?`<svg class="detail" viewBox="55 100 155 155" role="img" aria-label="${esc(label)}"><image href="${esc(path)}" width="560" height="350"/></svg>`:`<img src="${esc(path)}" alt="${esc(label)}" loading="lazy">`}</a><figcaption>${esc(label)}</figcaption></figure>`;
const css=(await readFile(resolve(root,'results/round-010/index.html'),'utf8')).match(/<style>([\s\S]+?)<\/style>/)[1];
const times=[.02,.08,.12,.2,.36,.49],figures=times.map(t=>({...shot(fire,t)}));
const rejected=(review.rejected??[]).map(x=>`<h3>${esc(x.title)}</h3><p>${esc(x.reason)}</p><div class="pair">${(x.images??[]).map(y=>fig(y.file,y.label,true)).join('')}</div>`).join('');
const html=`<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>魔力が集まり、小さく灯る — 魔法VFX研究 第11版</title><style>${css}.detail{display:block;width:100%;background:#04080b}.controls{display:flex;flex-wrap:wrap;gap:.5rem}.frame{max-width:850px;margin:auto}.frame img{width:100%}button[aria-pressed="true"]{border-color:#ffad54;background:#392617;color:#fff3dc}</style><main>
<header><p class="eyebrow">TENSEI MAGIC LAB / CONVERGING SPARKS / ROUND 011</p><h1>魔力が集まり、小さく灯る。</h1><p class="lead">${esc(review.summary)}</p><p><a class="button" href="viewer.html#fire-orb">この版を3Dで再生</a> · <a href="../../index.html#fire-orb">最新カタログ</a> · <a href="../round-010/index.html">前回の火球</a></p><div class="hero">${fig(shot(fire,.08).file,'小さな火花が手元へ集まる / 0.08秒',true)}${fig(shot(fire,.2).file,'短く、橙色に灯る種火 / 0.20秒',true)}</div><p class="small">手元の拡大です。クリックすると同じ時刻の全景を開きます。</p></header>
<section><h2>種火ができる、少し前から</h2><p>${esc(review.gather)}</p><p>${esc(review.seed)}</p><p>${esc(review.compression)}</p></section>
<section><h2>同じ時刻の手元を比べる</h2>${[.08,.2,.49].map(t=>`<h3>${t.toFixed(2)}秒</h3><div class="pair">${fig('../round-010/'+shot(old,t).file,'前回 / '+t.toFixed(2)+'秒',true)}${fig(shot(fire,t).file,'今回 / '+t.toFixed(2)+'秒',true)}</div>`).join('')}</section>
<section><h2>集束から凝縮まで、時間を止めて確認</h2><div class="controls">${times.map(t=>`<button data-time="${t}" aria-pressed="${t===.08}">${t.toFixed(2)}秒</button>`).join('')}</div><div class="pair" id="seed-study">${fig(shot(fire,.08).file,'手元 / 0.08秒',true)}${fig(shot(fire,.08).file,'全景 / 0.08秒')}</div><p class="small">静止画の切り替えです。内側へ加速する火花と、種火が出る順序は3D再生で確認してください。</p></section>
${rejected?`<details><summary>途中の候補から修正した点</summary>${rejected}</details>`:''}
<section><h2>検証と残る差</h2><p>${esc(review.observation)}</p><p>${esc(review.validation)}</p><p class="notice">${esc(review.limits)}</p><p><a href="other-recipes-checks.json">飛翔以降と他15種の一致</a> · <a href="archive-checks.json">252画像・再現性・復元</a> · <a href="native-controls.json">実ブラウザでの確認</a> · <a href="decision.json">採否</a> · <a href="source/README.md">保存した描画ソース</a> · <a href="../round-011-plan.json">着手前の計画</a></p></section>
<details><summary>全25時刻と検証記録</summary><div class="frames">${fire.motionSamples.map(s=>fig(s.file,`${s.time.toFixed(3)}秒 / ${s.label}`)).join('')}</div><pre>${esc(JSON.stringify(review.checks,null,2))}</pre></details><footer>利用者の指摘に基づく種火の改修。火花の経路と火炎は独自のプロシージャル表現です。</footer></main><script>
const samples=${JSON.stringify(figures.map(s=>({time:s.time,file:s.file,label:s.label})))};const host=document.querySelector('#seed-study');for(const b of document.querySelectorAll('[data-time]'))b.onclick=()=>{const s=samples.find(s=>s.time===Number(b.dataset.time));for(const f of host.children){f.querySelector('a').href=s.file;const img=f.querySelector('img'),image=f.querySelector('image');if(img){img.src=s.file;img.alt=s.label;}if(image)image.setAttribute('href',s.file);f.querySelector('figcaption').textContent=(img?'全景':'手元')+' / '+s.time.toFixed(2)+'秒';}for(const x of document.querySelectorAll('[data-time]'))x.setAttribute('aria-pressed',String(x===b));};
</script></html>`;
for(const m of html.matchAll(/(?:href|src)="([^"#]+)(?:#[^"]*)?"/g)){if(/^(https?:|data:)/.test(m[1])||m[1]==='archive-checks.json')continue;await stat(resolve(dir,m[1]));}
await writeFile(resolve(dir,'index.html'),html);console.log('round-011 seed research: 25 fire times and same-time hand comparisons');
