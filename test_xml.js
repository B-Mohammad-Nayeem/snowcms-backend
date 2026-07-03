const fs = require('fs');
const xml = fs.readFileSync('demo_update_set_with_errors.xml', 'utf-8');

function extractXmlTag(xmlString, tag) {
  const match = xmlString.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match ? match[1].trim() : null;
}

const updateBlocks = [];
const blockRe = /<sys_update_xml[\s\S]*?>([\s\S]*?)<\/sys_update_xml>/g;
let m;
while ((m = blockRe.exec(xml)) !== null) {
  let block = m[1];
  block = block.replace(
    /<payload>\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*<\/payload>/g,
    (_, inner) => `<payload>${inner}</payload>`
  );
  updateBlocks.push({
    name: extractXmlTag(block, 'name') || '',
    payload: extractXmlTag(block, 'payload') || '',
  });
}

const businessRules = [];
const clientScripts = [];

updateBlocks.forEach(update => {
  let payload = update.payload;
  const name = update.name;
  
  if (name.startsWith('sys_script_client_')) {
    clientScripts.push({ table: extractXmlTag(payload, 'table') || 'global' });
  } else if (name.startsWith('sys_script_')) {
    businessRules.push({ collection: extractXmlTag(payload, 'collection') || 'global' });
  }
});

const groupBy = (arr, key) => arr.reduce((acc, obj) => {
  const group = obj[key] || 'global';
  acc[group] = acc[group] || [];
  acc[group].push(obj);
  return acc;
}, {});

console.log("brByTable keys:", Object.keys(groupBy(businessRules, 'collection')));
console.log("csByTable keys:", Object.keys(groupBy(clientScripts, 'table')));
