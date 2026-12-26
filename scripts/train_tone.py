"""Build FrameCue's offline exposure and white balance estimator.

Run from the repository root with Python 3.11 and numpy 2.4.6. Training uses
synthetic pixel distributions, no image files, network or user history.
"""
from pathlib import Path
import json

import numpy as np

rng = np.random.default_rng(20261226)


def samples(n):
    # Random mixtures of light and shade around middle grey in linear RGB.
    uniform = lambda lo, hi: rng.uniform(lo, hi, (n, 1))
    ev, temp, tint = uniform(-1.75, 1.75), uniform(-1, 1), uniform(-1, 1)
    values = rng.normal(0, uniform(.45, 2.1), (n, 256)) + uniform(-.62, .62)
    values += (rng.random(values.shape) < uniform(0, .35)) * uniform(-2, 2)
    scene = np.minimum(.18 * np.exp2(values), 1)
    # A real scene is rarely neutral. Model subject colour separately from illumination.
    red_blue = rng.normal(uniform(-.135, .135), .12, scene.shape)
    green = rng.normal(uniform(-.095, .095), .09, scene.shape)
    r = scene * (1 + red_blue + green)
    g = scene * (1 - green)
    b = scene * (1 - red_blue + green)
    # Known target gains are inverted to create the input.
    def encode(channel, gain):
        linear = (channel / (np.exp2(ev) * gain)).clip(0, 1)
        return np.where(linear <= .0031308, 12.92 * linear, 1.055 * linear ** (1/2.4) - .055)

    r = encode(r, 1 + .216 * temp + .108 * tint)
    g = encode(g, 1 - .108 * tint)
    b = encode(b, 1 - .216 * temp + .108 * tint)
    y = .2126 * r + .7152 * g + .0722 * b
    q = np.quantile(y, [.05, .25, .5, .75, .95], axis=1).T
    avg = lambda a: a.mean(axis=1)
    x = np.column_stack((q, avg(y < .04), avg(y > .96), avg(r - b), avg((r + b) / 2 - g)))
    return x, np.hstack((ev, temp, tint))


x, y = samples(16000)
test, target = samples(2400)
mean, std = x.mean(axis=0), x.std(axis=0)
x = (x - mean) / std
test = (test - mean) / std
w, bias = rng.normal(0, .22, (9, 16)), np.zeros(16)
v, offset = rng.normal(0, .18, (16, 3)), np.zeros(3)
params = (w, bias, v, offset)
m, s = [[np.zeros_like(p) for p in params] for _ in range(2)]
for t in range(1, 3601):
    i = rng.integers(len(x), size=192)
    h = np.tanh(x[i] @ w + bias)
    out = (h @ v + offset - y[i]) / len(i)
    d = (out @ v.T) * (1 - h**2)
    for k, grad in enumerate((x[i].T @ d, d.sum(0), h.T @ out, out.sum(0))):
        m[k] = .9 * m[k] + .1 * grad
        s[k] = .999 * s[k] + .001 * grad**2
        params[k][:] -= .004 * (m[k] / (1 - .9**t)) / (np.sqrt(s[k] / (1 - .999**t)) + 1e-8)

estimate = np.tanh(test @ w + bias) @ v + offset
mae = np.abs(estimate - target).mean(0)
print("Held-out MAE (EV, warmth, tint)", mae * [1, 80, 60])
print("No corrections", np.abs(target).mean(0) * [1, 80, 60])
assert np.all(mae < np.abs(target).mean(0))
model = {k: a.round(7).tolist() for k, a in
         zip(("mean", "std", "w", "bias", "v", "offset"), (mean, std, *params))}
Path("src/tone-network.json").write_text(json.dumps(model, separators=(",", ":")) + "\n", encoding="utf8")
