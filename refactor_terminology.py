import os
import re

directories = ['src', 'routes']

replacements = [
    # UI Strings strictly bounded by HTML tags or quotes where safe
    (r'>Sentinel<', '>Instance Scan<'),
    (r'>Sentinel Engine<', '>Instance Scan Engine<'),
    (r'>Code Scanner<', '>Instance Scan<'),
    (r'Sentinel bulk scanner', 'Instance Scan bulk scanner'),
    (r'>Conflicts<', '>Findings<'),
    (r'>Conflict<', '>Finding<'),
    (r'Total Conflicts', 'Total Findings'),
    (r'logic conflicts', 'logic findings'),
    (r'Instance Conflict Manager', 'Instance Scan Engine'),
    (r'Instance Conflict Manager Trailer', 'Instance Scan Engine Trailer'),
    (r'ServiceNow Conflict Manager', 'ServiceNow Instance Scan'),
    (r'Conflicts \(', 'Findings ('),
    (r'>Bulk Auto-Fix', '>Bulk Auto-Remediate'),
    (r'>Bulk Fix', '>Bulk Remediate'),
    (r'Bulk Auto-Fix Selected', 'Bulk Auto-Remediate Selected'),
    (r'Bulk Auto-Fix All', 'Bulk Auto-Remediate All'),
    (r'>Fix Table<', '>Remediate Table<'),
    (r'>Generate AI Fix<', '>Generate AI Remediation<'),
    (r'>Retry AI Fix<', '>Retry AI Remediation<'),
    (r'>Recommended Fix<', '>Recommended Remediation<'),
    (r'AI Fix:', 'AI Remediation:'),
    (r'Code Fixes', 'Code Remediations'),
    (r'>Ignored Conflicts<', '>Muted Findings<'),
    (r'>Ignore Conflict<', '>Mute Finding<'),
    (r'>Unignore<', '>Unmute<'),
    (r'>Ignored<', '>Muted<'),
    (r'>Ignore<', '>Mute<'),
    (r'>Ask Copilot<', '>Ask Now Assist<'),
    (r'>Copilot<', '>Now Assist<'),
]

def process_file(filepath):
    if not filepath.endswith(('.jsx', '.js', '.css', '.html')):
        return
        
    with open(filepath, 'r', encoding='utf-8') as f:
        content = f.read()
        
    new_content = content
    for pattern, repl in replacements:
        new_content = re.sub(pattern, repl, new_content)
        
    if new_content != content:
        with open(filepath, 'w', encoding='utf-8') as f:
            f.write(new_content)
        print(f"Updated {filepath}")

for d in directories:
    for root, dirs, files in os.walk(d):
        for file in files:
            process_file(os.path.join(root, file))
