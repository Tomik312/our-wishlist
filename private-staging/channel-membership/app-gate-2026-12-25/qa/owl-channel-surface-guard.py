#!/usr/bin/env python3
"""Read-only inventory-drift guard, not a proof of authorization.

Run against the source root, never an actual DB/host. The manifest contains only
relative paths, identifiers, capability names and counts, never request bodies.
Intentional surface changes require a human-reviewed inventory update.
"""
import argparse
import collections
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
BASELINE = HERE / 'owl-channel-surface-pr155.json'
SOURCES = {'js', 'ts', 'jsx', 'tsx', 'mjs', 'cjs'}
LITERAL = r'[\'\"]([A-Za-z0-9_.:-]+)[\'\"]'
CALLS = re.compile(r'\.\s*(from|rpc|schema|channel|invoke|storage|on|track|send)\s*\(\s*')
TRACKED_DYNAMIC = {'rpc', 'schema', 'channel', 'invoke', 'track', 'storage'}
SQL_IDENT = r'([a-zA-Z_][\w.]*)'


def manifest(root):
    out = collections.Counter()

    def item(file, kind, name):
        out[(file.relative_to(root).as_posix(), kind, name)] += 1

    for sub in ('react-preview/src', 'supabase/functions'):
        base = root / sub
        if not base.is_dir():
            raise ValueError(f'missing source root {sub}')
        for file in sorted(base.rglob('*')):
            if not file.is_file() or file.suffix[1:] not in SOURCES or 'node_modules' in file.parts:
                continue
            data = file.read_text(encoding='utf-8')
            for m in CALLS.finditer(data):
                kind = m.group(1)
                found = re.match(LITERAL, data[m.end():])
                if found is not None:
                    # Restrict on()/send() to data transport events. Ordinary UI
                    # event handlers are not part of this inventory.
                    if kind == 'on' and found[1] not in {'postgres_changes','presence','broadcast'}:
                        continue
                    item(file, kind, found[1])
                elif kind in TRACKED_DYNAMIC:
                    item(file, kind, 'dynamic')
            for m in re.finditer(r'\bapiCall\s*\(\s*' + LITERAL, data):
                item(file, 'apiCall', m[1])
            for m in re.finditer(r'\baction\s*===\s*' + LITERAL, data):
                item(file, 'edge_action', m[1])
            for m in re.finditer(r'\.auth\s*\.\s*(\w+)\s*\(', data):
                item(file, 'auth', m[1])
            for kind, pattern in (
                ('client', r'\bcreateClient\s*\('),
                ('fetch', r'\bfetch\s*\('),
                ('transport', r'/(?:rest|functions)/v1/'),
                ('realtime_manage', r'\.\s*(?:removeChannel|setAuth|subscribe)\s*\('),
                ('storage_ref', r'\.\s*storage\s*\.'),
                ('serve', r'\bDeno\.serve\s*\('),
            ):
                for _ in re.finditer(pattern, data):
                    item(file, kind, 'call')

    for file in [root / 'supabase_setup.sql', *sorted((root / 'supabase/migrations').glob('*.sql'))]:
        data = file.read_text(encoding='utf-8')
        for kind, pattern in (
            ('sql_function', r'\bcreate\s+(?:or\s+replace\s+)?function\s+' + SQL_IDENT),
            ('sql_table', r'\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?' + SQL_IDENT),
            ('sql_schema', r'\bcreate\s+schema\s+(?:if\s+not\s+exists\s+)?' + SQL_IDENT),
            ('sql_view', r'\bcreate\s+(?:or\s+replace\s+)?(?:materialized\s+)?view\s+' + SQL_IDENT),
            ('sql_trigger', r'\bcreate\s+trigger\s+' + SQL_IDENT),
            ('sql_publication', r'\balter\s+publication\s+' + SQL_IDENT),
            ('sql_security_definer', r'\b(security\s+definer)\b'),
            ('sql_grant', r'\b(grant)\s+[^;]+;'),
            ('sql_revoke', r'\b(revoke)\s+[^;]+;'),
        ):
            for m in re.finditer(pattern, data, re.I):
                item(file, kind, m[1].lower().replace('\n', ' '))
        for m in re.finditer(r'\bcreate\s+policy\s+(?:"([^"]+)"|([\w]+))', data, re.I):
            item(file, 'sql_policy', m[1] or m[2])
    cfg = root / 'supabase/config.toml'
    for m in re.finditer(r'^\[functions\.([\w-]+)\]', cfg.read_text(encoding='utf-8'), re.M):
        item(cfg, 'edge_config', m[1])
    return [dict(file=f, kind=k, name=n, count=c) for (f, k, n), c in sorted(out.items())]


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('source_root', type=Path)
    ap.add_argument('--emit', action='store_true', help='print proposed manifest, no writes')
    ap.add_argument('--baseline', type=Path, default=BASELINE)
    args = ap.parse_args()
    observed = manifest(args.source_root.resolve())
    if args.emit:
        print(json.dumps(observed, ensure_ascii=False, indent=2))
        return 0
    expected = json.loads(args.baseline.read_text(encoding='utf-8'))
    def index(rows):
        return {(r['file'],r['kind'],r['name']): r['count'] for r in rows}
    a, b = index(expected), index(observed)
    changes = [(k,a.get(k,0),b.get(k,0)) for k in sorted(a.keys() | b.keys()) if a.get(k,0) != b.get(k,0)]
    if changes:
        for (f, k, n), old, new in changes:
            print(f'REVIEW {f} {k} {n}: {old} -> {new}', file=sys.stderr)
        print('Surface inventory changed: review and update the audited manifest.', file=sys.stderr)
        return 1
    print(f'Inventory matches {len(observed)} reviewed rows ({sum(r["count"] for r in observed)} indicators); not authorization proof.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
