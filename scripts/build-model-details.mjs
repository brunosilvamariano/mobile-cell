import fs from 'node:fs';
const raw=JSON.parse(fs.readFileSync('.next/model-specifications-source.json'));
const names={Black:'Preto',White:'Branco',Green:'Verde',Yellow:'Amarelo',Purple:'Roxo',Red:'Vermelho',Starlight:'Estelar',Midnight:'Meia-noite',Blue:'Azul',Pink:'Rosa',Graphite:'Grafite',Gold:'Dourado',Silver:'Prateado','Sierra Blue':'Azul Sierra','Alpine Green':'Verde alpino','Space Black':'Preto espacial','Deep Purple':'Roxo profundo','Black Titanium':'Titânio preto','White Titanium':'Titânio branco','Blue Titanium':'Titânio azul','Natural Titanium':'Titânio natural','Desert Titanium':'Titânio deserto',Teal:'Verde-acinzentado',Ultramarine:'Ultramarino',Glacier:'Glacial',Burgundy:'Bordô',Natural:'Natural','Jet Black':'Preto brilhante','Rose Gold':'Ouro rosa',Slate:'Ardósia'};
const result={};
for(const [name,r] of Object.entries(raw)){
 const finish=(r.sections.Finish||r.sections['Material and Finish']||'').split(/Ceramic|Aluminum design|Titanium design|Aluminum unibody/)[0];
 let remaining=finish.replace(/\(PRODUCT\)\s*RED/g,'Red');const colors=[];
 for(const term of Object.keys(names).sort((a,b)=>b.length-a.length)){const re=new RegExp('\\b'+term+'\\b','g');if(re.test(remaining)){colors.push(names[term]);remaining=remaining.replace(re,'');}}
 const display=r.sections.Display||'';const inch=display.match(/([\d.]+)[‑-]inch/);const chip=(r.sections.Chip||'').match(/^(A\d+(?: Bionic| Pro)?|S\d+)/)?.[0];
 const specs=[];if(display)specs.push(['Tela',name.startsWith('iPhone')?`${inch?.[1].replace('.',',')||'—'}″ · ${display.includes('LCD')?'Liquid Retina HD':'Super Retina XDR OLED'}${display.includes('ProMotion')?' com ProMotion':''}`:display.includes('LTPO3')?'Retina OLED LTPO3 sempre ativa':display.includes('Always')?'Retina OLED sempre ativa':'Retina OLED']);if(chip)specs.push(['Processador',chip]);
 if(name.startsWith('iPhone')){const c=r.sections.Camera||'';const max=/Pro/.test(name)?(c.includes('48MP')?'Sistema Pro de câmeras com sensor principal de 48 MP':'Sistema Pro de três câmeras de 12 MP'):(c.includes('48MP')?'Câmera principal de 48 MP e ultra-angular':'Duas câmeras de 12 MP');specs.push(['Câmeras',max],['Conexão',name==='iPhone 11'?'4G LTE, Wi-Fi e Bluetooth':'5G, Wi-Fi e Bluetooth'],['Conector',Number(name.match(/\d+/)?.[0])>=15?'USB-C':'Lightning'],['Autenticação','Face ID']);}else specs.push(['Conectividade','GPS, Wi-Fi e Bluetooth'],['Compatibilidade','Requer iPhone compatível']);
 result[name==='Apple Watch SE (2nd generation)'?'Apple Watch SE 2':name]={source:r.page,colors,specs};
}
const bands=JSON.parse(fs.readFileSync('src/data/watch-finishes.json'));
for(const [model,finishes] of Object.entries(bands)) if(result[model]) result[model].colors=Object.keys(finishes);
fs.writeFileSync('src/data/model-details.json',JSON.stringify(result,null,2));console.log('Prepared',Object.keys(result).length,'models');
