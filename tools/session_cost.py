"""Token use per model request from a Claude Code session log.
Usage: python3 tools/session_cost.py ~/.claude/projects/<folder>/<session>.jsonl"""
import json, sys
seen, tot = {}, [0, 0, 0, 0]
for line in open(sys.argv[1]):
    d = json.loads(line)
    m = d.get('message') or {}
    if d.get('type') != 'assistant' or 'usage' not in m: continue
    r = seen.setdefault(m.get('id'), dict(t=d['timestamp'], tools=[]))
    u = m['usage']
    r['u'] = [u.get('input_tokens', 0), u.get('cache_creation_input_tokens', 0), u.get('cache_read_input_tokens', 0), u.get('output_tokens', 0)]
    r['end'] = d['timestamp']
    r['tools'] += [c['name'].split('__')[-1] for c in m.get('content', []) if c.get('type') == 'tool_use']
print(f"{'time':9}{'input':>8}{'cache wr':>10}{'cache rd':>10}{'output':>8}  tools")
for r in seen.values():
    tot = [a + b for a, b in zip(tot, r['u'])]
    print(f"{r['end'][11:19]:9}{r['u'][0]:8}{r['u'][1]:10}{r['u'][2]:10}{r['u'][3]:8}  {','.join(r['tools'])[:70]}")
print(f"{'TOTAL':9}{tot[0]:8}{tot[1]:10}{tot[2]:10}{tot[3]:8}")
