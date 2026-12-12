// The TV's own look (the starter's stylesheet is left out on /tv). Sizes follow the viewport so any TV resolution
// fills the screen. System fonts only: nothing to download, so nothing to miss offline.
export const TV_CSS = `
html,body{margin:0;height:100%;background:#14201C;color:#F3EDE0;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;overflow:hidden;cursor:none}
.tv{display:flex;width:100vw;height:100vh}
.tv-side{width:31vw;box-sizing:border-box;padding:4vh 2.2vw;background:#0F1A17;display:flex;flex-direction:column;gap:1.6vh}
.tv-name{font-size:2.1vw;font-weight:600;line-height:1.2}
.tv-address{font-size:1.15vw;color:#A9A291;margin-top:-1vh}
.tv-clock{font-size:6vw;font-weight:600;line-height:1;font-variant-numeric:tabular-nums;margin-top:1vh}
.tv-date{font-size:1.35vw;color:#D9D2C1;line-height:1.5}
.tv-rows{display:flex;flex-direction:column;gap:.3vh;margin-top:1vh}
.tv-row{display:flex;justify-content:space-between;padding:1vh 1.1vw;border-radius:.8vw;font-size:1.75vw;color:#D9D2C1;font-variant-numeric:tabular-nums}
.tv-row.on{background:#D4A64A;color:#14201C;font-weight:600}
.tv-main{flex:1;display:flex;flex-direction:column;min-width:0}
.tv-stage{flex:1;position:relative;overflow:hidden}
.tv-stage img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.tv-top{position:absolute;left:3.5vw;right:3.5vw;top:4vh;display:flex;justify-content:space-between;align-items:center;gap:2vw}
.tv-next{font-size:1.6vw;color:#D9D2C1;background:rgba(15,26,23,.78);padding:1vh 1.2vw;border-radius:.8vw}
.tv-next b{color:#D4A64A}.tv-next span{font-size:2.3vw;color:#F3EDE0;margin-left:.8vw;font-variant-numeric:tabular-nums}
.tv-chip{font-size:1.1vw;padding:.6vh 1vw;border-radius:99vw;border:1px solid #5B6B65;background:rgba(15,26,23,.78);color:#D9D2C1;white-space:nowrap}
.tv-caption{position:absolute;left:3.5vw;bottom:5vh;max-width:60%;background:rgba(15,26,23,.82);padding:2.4vh 2vw;border-radius:1vw}
.tv-caption small{display:block;font-size:1.15vw;letter-spacing:.08em;text-transform:uppercase;color:#D4A64A;margin-bottom:1vh}
.tv-caption strong{font-size:2.8vw;line-height:1.2}
.tv-ticker{height:7.5vh;background:#D4A64A;color:#14201C;font-size:1.7vw;display:flex;align-items:center;padding:0 2vw;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tv-warn{position:fixed;inset:0;background:#2A1210;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3vh;text-align:center;padding:0 8vw}
.tv-warn h1{font-size:4.6vw;margin:0}.tv-warn p{font-size:2vw;margin:0;color:#F1D6CF;max-width:70vw}
.tv-pair{position:fixed;inset:0;background:#0F1A16;display:flex;align-items:center;justify-content:center;gap:6vw;padding:0 8vw}
.tv-pair h1{font-size:3.4vw;margin:0 0 2vh}.tv-pair p{font-size:1.8vw;margin:0 0 1.5vh;color:#C9D6CF;max-width:46vw}
.tv-pair .code,.tv-pair-badge .code{font-variant-numeric:tabular-nums;letter-spacing:.12em;color:#D4A64A;font-weight:700}
.tv-pair .code{font-size:7vw;margin:3vh 0}
.tv-pair svg{width:26vw;height:26vw;border-radius:1vw}
.tv-pair-badge{position:fixed;right:2vw;bottom:10vh;display:flex;gap:1.5vw;align-items:center;background:rgba(15,26,22,.92);border:1px solid #D4A64A;border-radius:1vw;padding:1.2vw 1.6vw;max-width:40vw}
.tv-pair-badge svg{width:9vw;height:9vw;flex:none}.tv-pair-badge p{margin:0;font-size:1.2vw;color:#C9D6CF}.tv-pair-badge .code{font-size:2.6vw}
`
