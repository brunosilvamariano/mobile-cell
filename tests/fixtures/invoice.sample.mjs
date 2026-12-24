export const invoiceKey='42261212345678000199550010000001231123456780';
export function invoiceXml(day='2026-12-24') {return `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00"><NFe><infNFe Id="NFe${invoiceKey}" versao="4.00">
<ide><mod>55</mod><serie>1</serie><nNF>123</nNF><dhEmi>${day}T10:30:00-03:00</dhEmi><tpNF>1</tpNF><finNFe>1</finNFe></ide>
<emit><CNPJ>12345678000199</CNPJ><xNome>FORNECEDOR TESTE &amp; CIA</xNome><enderEmit><fone>47900000000</fone></enderEmit></emit>
<dest><CNPJ>99876543000100</CNPJ><xNome>LOJA DE TESTE LOCAL</xNome></dest>
<det nItem="1"><prod><cProd>AP001</cProd><xProd>Aparelhos de teste A</xProd><uCom>UN</uCom><qCom>3.0000</qCom><vUnCom>333.3333333333</vUnCom><vProd>1000.00</vProd><vDesc>10.00</vDesc><vFrete>50.00</vFrete><indTot>1</indTot></prod></det>
<det nItem="2"><prod><cProd>AP002</cProd><xProd>Aparelho de teste B</xProd><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>500.0000000000</vUnCom><vProd>500.00</vProd><indTot>1</indTot></prod></det>
<total><ICMSTot><vBC>1500.00</vBC><vICMS>180.00</vICMS><vProd>1500.00</vProd><vDesc>10.00</vDesc><vFrete>50.00</vFrete><vSeg>0.00</vSeg><vOutro>0.00</vOutro><vIPI>100.00</vIPI><vNF>1640.00</vNF></ICMSTot></total>
</infNFe></NFe><protNFe><infProt><chNFe>${invoiceKey}</chNFe><cStat>100</cStat></infProt></protNFe></nfeProc>`;}
