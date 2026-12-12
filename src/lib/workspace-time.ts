export function elapsedLabel(value:unknown,language:string,hoursOnly=false) {
 if(typeof value!=='string') return '';
 const timestamp=Date.parse(value);
 if(!Number.isFinite(timestamp)) return '';
 const minutes=Math.max(0,Math.floor((Date.now()-timestamp)/60000));
 if(hoursOnly) {
  const hours=Math.floor(minutes/60);
  const unit=hours<24?'hour':'day';
  const value=hours<24?hours:Math.floor(hours/24);
  const duration=new Intl.NumberFormat(language,{style:'unit',unit,unitDisplay:'long'});
  return value===0?'< '+duration.format(1):duration.format(value);
 }
 const format=new Intl.RelativeTimeFormat(language,{numeric:'auto'});
 if(minutes<60) return format.format(-minutes,'minute');
 if(minutes<1440) return format.format(-Math.floor(minutes/60),'hour');
 return format.format(-Math.floor(minutes/1440),'day');
}
