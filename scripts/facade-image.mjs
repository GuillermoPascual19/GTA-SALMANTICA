// RGB, coordenadas en centros de píxel. Proyectar destino -> origen evita huecos.
export function rectify({ data, width, height }, corners, w, h) {
  if (corners?.length !== 4 || !corners.every(([x,y], i) => {
    const [u,v] = corners[(i+1)%4], [s,t] = corners[(i+2)%4];
    return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x < width && y >= 0 && y < height
      && (u-x)*(t-v) - (v-y)*(s-u) > 0;
  })) throw Error('Se requieren cuatro esquinas convexas en sentido horario dentro de la foto');
  const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]] = corners;
  // Homografía del cuadrado unidad con denominador 1 + g*u + k*v.
  const a = x1-x2, b = x3-x2, c = x0-x1+x2-x3;
  const d = y1-y2, e = y3-y2, f = y0-y1+y2-y3;
  const det = a*e-b*d, g = (c*e-b*f)/det, k = (a*f-c*d)/det;
  const out = Buffer.alloc(w*h*3);
  for (let j=0; j<h; j++) for (let i=0; i<w; i++) {
    const u=i/(w-1), v=j/(h-1), z=1+g*u+k*v;
    const project = (p,q,r) => (p*(1-u-v)+q*(1+g)*u+r*(1+k)*v)/z;
    const x=project(x0,x1,x3), y=project(y0,y1,y3);
    const l=Math.max(0, Math.min(width-2, Math.floor(x)));
    const t=Math.max(0, Math.min(height-2, Math.floor(y)));
    for (let ch=0; ch<3; ch++) {
      const row = r => {
        const p=(r*width+l)*3+ch;
        return data[p]+(data[p+3]-data[p])*(x-l);
      };
      out[(j*w+i)*3+ch]=Math.round(row(t)*(1-y+t)+row(t+1)*(y-t));
    }
  }
  return out;
}

export function relief(rgb,w,h) {
  const lum = new Uint8Array(w*h), hist = new Uint32Array(256);
  const mean = new Float32Array(h);
  for (let i=0; i<lum.length; i++) {
    const p=i*3;
    lum[i]=(54*rgb[p]+183*rgb[p+1]+19*rgb[p+2]) >> 8;
    hist[lum[i]]++;
    mean[Math.floor(i/w)] += lum[i]/w;
  }
  // Percentil 65 como referencia de pared. Ignorar puntos oscuros aislados.
  let wall=0, left=w*h*0.65;
  while ((left-=hist[wall])>0) wall++;
  const depth = new Float32Array(w*h);
  for (let y=1; y<h-1; y++) {
    const band = Math.abs(mean[y]-wall)>30 &&
      Math.min(Math.abs(mean[y]-mean[y-1]), Math.abs(mean[y]-mean[y+1]))<12;
    let hits=0;
    for (let x=0; x<w; x++) if (Math.abs(lum[y*w+x]-mean[y])<25) hits++;
    for (let x=1; x<w-1; x++) {
      const i=y*w+x;
      let dark=0;
      for (let j=-1;j<=1;j++) for (let k=-1;k<=1;k++) {
        if (lum[i+j*w+k]<wall*0.55) dark++;
      }
      depth[i]=band && hits>w*0.8 ? 2 : dark>=6 ? -4 : 0;
    }
  }
  // Diferencias centradas. En la imagen Y crece hacia abajo, en UV hacia arriba.
  const normal=Buffer.alloc(w*h*3);
  for (let i=0; i<depth.length; i++) {
    const x=((depth[i-1]??0)-(depth[i+1]??0))/2;
    const y=((depth[i+w]??0)-(depth[i-w]??0))/2;
    const scale=127/Math.hypot(x,y,1);
    normal[i*3]=Math.round(128+x*scale);
    normal[i*3+1]=Math.round(128+y*scale);
    normal[i*3+2]=Math.round(128+scale);
  }
  return { depth, normal };
}
