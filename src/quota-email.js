// Transactional email: inline styles and presentation tables; no remote assets.
const escapeHtml=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=n=>n.toLocaleString('en-US');
const note='仅统计 API Hub 应用实际发起的上游请求，包含失败；参考额度不会限制调用。';
export function quotaEmail({items,day,zone,origin}){
 const rows=items.map(x=>{
  const rate=x.attempts/x.dailyQuota*100;
  const status=x.attempts>x.dailyQuota?'已超过额度':x.level==='reached'?'已达到额度':'接近额度';
  return {...x,status,rate:rate.toFixed(1)+'%',width:Math.min(100,Math.max(0,rate)),remaining:Math.max(0,x.dailyQuota-x.attempts),link:origin+'/?provider='+encodeURIComponent(x.id),color:x.level==='reached'?'#b91c1c':'#9a5300',tint:x.level==='reached'?'#fef2f2':'#fff7ed'};
 });
 const text=['API 调用额度告警','统计日：'+day+' · '+zone,...rows.map(x=>x.name+' ('+x.id+')：'+x.attempts+' / '+x.dailyQuota+' 次，'+x.rate+'，'+x.status+'\n剩余额度：'+x.remaining+' 次\n'+x.link),note,'此邮件由 API Hub 自动发送。'].join('\n\n');
 const cards=rows.map(x=>`<tr><td style="padding:0 0 16px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #dce2e9;border-radius:10px;background:#ffffff"><tr><td style="padding:20px;overflow-wrap:anywhere;word-break:break-word">
 <p style="margin:0 0 6px;font-size:18px;font-weight:700;color:#172334">${escapeHtml(x.name)}</p>
 <p style="margin:0 0 14px;font-size:13px;color:#526174">${escapeHtml(x.id)}</p>
 <span style="display:inline-block;padding:5px 10px;background:${x.tint};color:${x.color};font-size:13px;font-weight:700;border-radius:5px">${x.status}</span>
 <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:16px 0"><tr><td width="50%" valign="top" style="padding-right:8px;color:#526174;font-size:13px">已调用<br><strong style="font-size:24px;color:#172334">${number(x.attempts)}</strong> 次</td><td width="50%" valign="top" style="color:#526174;font-size:13px">每日参考额度<br><strong style="font-size:24px;color:#172334">${number(x.dailyQuota)}</strong> 次</td></tr></table>
 <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td style="font-size:13px;color:#526174">额度使用率</td><td align="right" style="font-size:18px;font-weight:700;color:${x.color}">${x.rate}</td></tr></table>
 <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:8px 0 10px;background:#e5e7eb;border-radius:4px"><tr><td width="${x.width}%" height="8" bgcolor="${x.color}" style="font-size:1px;line-height:8px;border-radius:4px">&nbsp;</td>${x.width<100?`<td width="${100-x.width}%" style="font-size:1px;line-height:8px">&nbsp;</td>`:''}</tr></table>
 <p style="margin:0 0 18px;font-size:13px;color:#526174">剩余额度：${number(x.remaining)} 次</p>
 <table role="presentation" cellspacing="0" cellpadding="0"><tr><td bgcolor="#24364a" style="border-radius:6px"><a href="${escapeHtml(x.link)}" style="display:inline-block;padding:12px 18px;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none">查看 API 详情</a></td></tr></table>
 </td></tr></table></td></tr>`).join('');
 const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#f3f5f8;font-family:Arial,'Microsoft YaHei',sans-serif;color:#172334">
 <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#f3f5f8"><tr><td align="center" style="padding:24px 12px">
 <!--[if mso]><table role="presentation" width="600" cellspacing="0" cellpadding="0"><tr><td><![endif]-->
 <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border:1px solid #dce2e9;border-radius:12px"><tr><td style="padding:24px">
 <p style="font-size:20px;font-weight:700;margin:0;color:#24364a">API Hub</p><p style="margin:4px 0 20px;color:#526174;font-size:13px">API 接入中心</p>
 <h1 style="margin:0 0 8px;font-size:24px;line-height:1.4">API 调用额度告警</h1>
 <p style="margin:0 0 16px;color:#526174;font-size:13px">统计日：${escapeHtml(day)} · ${escapeHtml(zone)}</p>
 <p style="font-size:14px;line-height:1.6;margin:0 0 20px">以下 API 的今日调用量已接近或达到每日参考额度。</p>
 <table role="presentation" width="100%" cellspacing="0" cellpadding="0">${cards}</table>
 <p style="margin:4px 0 20px;font-size:12px;line-height:1.7;color:#526174">${note}</p>
 <p style="margin:0;padding-top:16px;border-top:1px solid #dce2e9;text-align:center;font-size:12px;color:#526174">此邮件由 API Hub 自动发送。</p>
 </td></tr></table><!--[if mso]></td></tr></table><![endif]-->
 </td></tr></table></body></html>`;
 return {subject:'[API Hub] API 调用额度告警',text,html};
}
