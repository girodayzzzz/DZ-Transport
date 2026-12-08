export const recordUuid=value=>typeof value==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);

export const requestReference=value=>recordUuid(value) || typeof value==='string' && /^DZT-[0-9]{8}-[A-Z0-9]{6}$/.test(value);

export function requestPageHref(path,reference) {
 return path+'?'+new URLSearchParams({ref:reference}).toString();
}
