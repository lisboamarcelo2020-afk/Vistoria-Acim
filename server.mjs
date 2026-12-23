import {sharedInspections} from './shared-inspections.mjs';
import http from 'node:http';
import {buildAnalysisInput} from './analysis-prompt.mjs';
import {readFile,stat} from 'node:fs/promises';
import {join,extname,resolve,sep} from 'node:path';
const root=new URL('.',import.meta.url).pathname,port=Number(process.env.PORT||3000);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.jpg':'image/jpeg','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
function send(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data))}
const server=http.createServer(async(req,res)=>{
 if(await sharedInspections(req,res,send))return;
 if(req.method==='POST'&&req.url==='/api/analyze'){
  if(!process.env.OPENAI_API_KEY)return send(res,503,{error:'A chave de IA ainda não foi configurada no servidor.'});
  let raw='';try{for await(const chunk of req){raw+=chunk;if(raw.length>22_000_000)return send(res,413,{error:'Envie menos fotos por análise.'})}
   const {room,notes,photos,detail='detailed',mode='room',contextDescription='',evidence={}}=JSON.parse(raw);
   if(!['room','highlights'].includes(mode)||typeof contextDescription!=='string'||contextDescription.length>10000||!evidence||typeof evidence!=='object'||Array.isArray(evidence)||['positive','negative'].some(k=>evidence[k]!==undefined&&(typeof evidence[k]!=='string'||evidence[k].length>5000))||typeof room!=='string'||room.length>100||typeof notes!=='string'||notes.length>10000||!Array.isArray(photos)||photos.length<1||photos.length>12||!photos.every(p=>typeof p==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p)))return send(res,400,{error:'Dados das fotos inválidos. Use até 12 fotos JPEG por cômodo.'});
   if(!['detailed','very-detailed'].includes(detail))return send(res,400,{error:'Selecione um nível de detalhe válido.'});
   const input=buildAnalysisInput({room,notes,photos,mode,contextDescription,evidence,detail});
   const upstream=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${process.env.OPENAI_API_KEY}`},body:JSON.stringify({model:process.env.OPENAI_MODEL||'gpt-5',store:false,input:[{role:'user',content:input}],max_output_tokens:8000})});
   if(!upstream.ok){
    const failure=await upstream.json().catch(()=>null);
    const knownCodes=['invalid_api_key','insufficient_quota','model_not_found','rate_limit_exceeded','billing_hard_limit_reached','invalid_image','invalid_image_format','image_too_large'];
    const code=knownCodes.includes(failure?.error?.code)?failure.error.code:'outro';
    console.warn('Falha na análise de fotos: OpenAI HTTP %d, código %s',upstream.status,code);
    return send(res,502,{error:'Serviço de IA indisponível. Verifique a chave, créditos e modelo configurado.'});
   }
   const data=await upstream.json();
   const description=(data.output||[]).flatMap(x=>x.content||[]).filter(x=>x.type==='output_text').map(x=>x.text).join('\n').trim();if(!description)return send(res,502,{error:'A IA não produziu um descritivo. Tente novamente.'});return send(res,200,{description});
  }catch(e){return send(res,500,{error:'Falha ao processar a análise. Tente novamente.'})}
 }
 if(req.method!=='GET')return send(res,405,{error:'Método não permitido'});
 const path=new URL(req.url,'http://localhost').pathname.match(/^\/(?:index-vistoria\.html)?$/)?'index.html':decodeURIComponent(new URL(req.url,'http://localhost').pathname.slice(1));
 if(!['index.html','index-vistoria.html','app.js','backup-pdf.mjs','sw.js','logo.jpg','icon.svg','manifest.webmanifest'].includes(path))return send(res,404,{error:'Arquivo não encontrado'});
 try{const file=resolve(root,path);if(!file.startsWith(resolve(root)+sep))return send(res,403,{error:'Acesso não permitido'});const bytes=await readFile(file);const headers={'Content-Type':types[extname(file)]||'application/octet-stream'};if(path==='index.html'||path==='sw.js')headers['Cache-Control']='no-cache';res.writeHead(200,headers);res.end(bytes)}catch(e){send(res,404,{error:'Arquivo não encontrado'})}
});
server.listen(port,()=>console.log(`Vistoria disponível em http://localhost:${port}`));
