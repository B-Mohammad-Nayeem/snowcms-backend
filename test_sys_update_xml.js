const dotenv = require('dotenv');
dotenv.config();

async function test() {
  const url = process.env.SN_INSTANCE_URL;
  const username = process.env.SN_USERNAME;
  const password = process.env.SN_PASSWORD;
  const basicAuth = Buffer.from(`${username}:${password}`).toString('base64');

  const prefixes = [
    'sys_script',
    'sys_script_client',
    'sys_ui_policy',
    'sys_script_include',
    'sys_ui_policy_action',
    'sys_hub_flow',
    'wf_workflow',
    'sys_data_policy2',
    'sys_ui_action',
    'sys_transform_map'
  ];
  const query = prefixes.map(p => `nameSTARTSWITH${p}`).join('^OR');
  const targetUrl = `${url}/api/now/table/sys_update_xml?sysparm_fields=name,type,target_name&sysparm_query=${encodeURIComponent(query)}&sysparm_limit=100`;
  console.log('Query:', query);
  console.log('Fetching:', targetUrl);

  try {
    const res = await fetch(targetUrl, {
      headers: {
        'Authorization': `Basic ${basicAuth}`,
        'Accept': 'application/json'
      }
    });
    const data = await res.json();
    console.log('Response Status:', res.status);
    if (data.error) {
      console.error('API Error:', data.error);
    } else {
      console.log('Records:', data.result);
    }
  } catch (err) {
    console.error('Fetch Error:', err);
  }
}

test();
