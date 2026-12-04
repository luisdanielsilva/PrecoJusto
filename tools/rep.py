# Strict replace: rep(path, old, new) fails loudly if `old` is not found exactly once.
import sys
def rep(path, old, new, count=1):
    s = open(path).read()
    n = s.count(old)
    if n != count:
        sys.exit(f"REPLACE FAILED in {path}: expected {count} match(es), found {n}:\n{old[:200]}")
    open(path, 'w').write(s.replace(old, new))
