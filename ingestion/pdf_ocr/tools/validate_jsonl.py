#!/usr/bin/env python3
"""Validate page-level ISNAD JSONL records without changing the source text."""
import argparse, json, sys
from pathlib import Path
REQUIRED = ['record_type','book_id','source_file','source_pdf_sha256','pdf_physical_page','pdf_page_total','text_ocr','ocr','verification','segmentation']
def main():
    ap=argparse.ArgumentParser(); ap.add_argument('jsonl'); args=ap.parse_args()
    p=Path(args.jsonl); count=0; errors=[]; pages=set()
    with p.open(encoding='utf-8') as f:
        for n,line in enumerate(f,1):
            if not line.strip(): continue
            try: r=json.loads(line)
            except Exception as e: errors.append((n,f'invalid JSON: {e}')); continue
            missing=[k for k in REQUIRED if k not in r]
            if missing: errors.append((n,f'missing fields: {missing}')); continue
            page=r['pdf_physical_page']
            if page in pages: errors.append((n,f'duplicate physical page: {page}'))
            pages.add(page)
            if r['verification']['status'] != 'unverified' and not r['verification'].get('verified_at'):
                errors.append((n,'verified status without verified_at'))
            if r['segmentation']['status']=='not_segmented' and r['segmentation']['hadith_record_ids']:
                errors.append((n,'not_segmented record has hadith_record_ids'))
            count+=1
    print(json.dumps({'file':str(p),'records':count,'unique_pages':len(pages),'errors':len(errors),'valid':not errors},indent=2,ensure_ascii=False))
    for n,msg in errors[:50]: print(f'line {n}: {msg}',file=sys.stderr)
    return 1 if errors else 0
if __name__=='__main__': raise SystemExit(main())
