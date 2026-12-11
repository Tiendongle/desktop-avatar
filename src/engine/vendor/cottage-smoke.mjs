export const defaults={rate:4.2,life:6.5,rise:43,wind:8,opacity:.36,max:40,sizeScale:2.15,turbulence:1};
const rand=(a,b)=>a+Math.random()*(b-a);
export class ChimneySmoke {
 constructor(options={}){this.config={...defaults,...options};this.reset();}
 reset(){this.particles=[];this.time=0;this.next=0;}
 update(dt,wind=this.config.wind){const c=this.config;dt=Math.max(0,Math.min(dt,.1));this.time+=dt;this.next-=dt;while(this.next<=0){this.next+=rand(.55,1.45)/c.rate;if(this.particles.length<c.max)this.particles.push({x:rand(-3,3),y:0,age:0,life:c.life*rand(.75,1.2),rise:rand(.65,1.35),drift:rand(-8,8),phase:rand(0,6.28),spin:rand(-.55,.55),angle:rand(0,6.28),size:rand(.72,1.3),aspect:rand(.7,1.3),density:rand(.65,1.2),variant:Math.floor(rand(0,6))});}for(const p of this.particles){p.age+=dt;const t=Math.min(1,p.age/p.life);p.x+=(wind*(.35+.65*t)+c.turbulence*(p.drift+12*Math.sin(p.phase+p.age*1.9)+7*Math.sin(this.time*1.2+p.y*.04))*Math.sqrt(t))*dt;p.y-=c.rise*p.rise*(1-.35*t)*dt;}this.particles=this.particles.filter(p=>p.age<p.life);return this.particles.map(p=>{const t=p.age/p.life;const size=(16+78*Math.pow(t,.8))*c.sizeScale*p.size;return {x:p.x,y:p.y,size,width:size*p.aspect,height:size/p.aspect,angle:p.angle+p.spin*p.age,variant:p.variant,alpha:c.opacity*p.density*Math.min(1,t*12)*Math.pow(1-t,.95)};});}
}
export function makeSmokeTextures(){return Array.from({length:6},(_,i)=>{const c=document.createElement('canvas');c.width=c.height=96;const g=c.getContext('2d');let seed=1234+i*7919;const r=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};for(let j=0;j<11;j++){const a=r()*Math.PI*2,d=r()*23,x=48+Math.cos(a)*d,y=48+Math.sin(a)*d,rad=13+r()*12;const grad=g.createRadialGradient(x,y,0,x,y,rad);grad.addColorStop(0,'rgba(226,220,207,.38)');grad.addColorStop(.45,'rgba(226,220,207,.22)');grad.addColorStop(1,'rgba(226,220,207,0)');g.fillStyle=grad;g.fillRect(0,0,96,96);}return c;});}

export function shadeDensity(data,w,h,strength=.18,highlight=.12,softness=.85){
 const a=new Uint8Array(w*h);for(let i=0;i<a.length;i++)a[i]=data[i*4+3];
 const at=(x,y)=>a[Math.max(0,Math.min(h-1,y))*w+Math.max(0,Math.min(w-1,x))]/255;
 const r=Math.max(1,Math.round(2+softness*5));
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;if(!a[y*w+x])continue;const d=at(x,y);let upstream=0;for(let k=1;k<=3;k++)upstream+=at(x-k*r,y-k*r)/3;
 const shadow=Math.min(1,upstream*1.6+Math.max(0,upstream-d)*.8)*strength;
 const lit=Math.max(0,d-upstream)*highlight;
 for(let k=0;k<3;k++){const base=[226,220,207][k],cool=[146,155,163][k],warm=[249,244,230][k];data[i+k]=Math.round(base+(cool-base)*shadow+(warm-base)*lit);}
 }return data;
}
