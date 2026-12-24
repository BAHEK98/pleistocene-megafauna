import sys, time, os, contextlib, numpy as np; from PIL import Image
import species, render
O = os.environ['OUT']
for k in sys.argv[1:]:
    t = time.time(); a = species.ALL[k](); b = a.build(); t1 = time.time()-t
    render.clear(); render.obj('b', b['V'], b['F'], b['C']*b['ao'][:, None])
    for g, r in ((a.hard, .45), (a.eyes, .1)):
        for i, (V, F, C) in enumerate(g): render.obj('h%d' % i, V, F, C, r)
    A = np.vstack([b['V']]+[h[0] for h in a.hard]); e = a.eyes[0][0].mean(0)
    with open(os.devnull, 'w') as dn:
        fd = os.dup(1); os.dup2(dn.fileno(), 1); render.shots(A, [(0, 5, 1, None), (50, 10, 1.05, None), (35, 6, 2.8, e)], f'{O}/{k}'); os.dup2(fd, 1)
    im = [Image.open(f'{O}/{k}_{i}.png').convert('RGB') for i in range(3)]; s = Image.new('RGB', (1920, 480))
    for i, x in enumerate(im): s.paste(x, (640*i, 0))
    s.save(f'{O}/{k}.png'); print(k, len(b['V']), len(b['F']), b['V'].min(0).round(2), b['V'].max(0).round(2), round(t1, 1), round(time.time()-t, 1), flush=True)
