"""Export a trained scikit-learn Random Forest to plain C with emlearn and check it.

Usage: python export_emlearn.py <model.pkl> <features.npz> <name> <out_dir>

Writes <name>_model.h (include in the Arduino sketch) and checks that the C
code gives the same class as scikit-learn on every feature row (compiled with
the host gcc). Flash/RAM/speed on the ESP32-C3 itself must be measured on the
board (esp_timer_get_time()); the numbers here are only the model size.
"""
import json
import os
import pickle
import subprocess
import sys
import tempfile

import emlearn
import numpy as np


def main(model_pkl, npz, name, out):
    with open(model_pkl, "rb") as f:
        model = pickle.load(f)
    d = np.load(npz, allow_pickle=True)
    X = d["X"].astype(np.float32)
    os.makedirs(out, exist_ok=True)
    header = os.path.join(out, f"{name}_model.h")
    for method in ("inline",):
        c = emlearn.convert(model, method=method, dtype="float")
        c.save(file=header if method == "inline" else header.replace(".h", "_loadable.h"), name=name)
    n_nodes = sum(e.tree_.node_count for e in model.estimators_)
    n_leaves = sum(e.tree_.n_leaves for e in model.estimators_)
    # compile a small host program and compare predictions with scikit-learn
    tmp = tempfile.mkdtemp()
    np.savetxt(os.path.join(tmp, "x.csv"), X, delimiter=",", fmt="%.6f")
    src = os.path.join(tmp, "main.c")
    with open(src, "w") as f:
        f.write(f'''#include <stdio.h>
#include "{os.path.abspath(header)}"
int main(void) {{
  float x[{X.shape[1]}]; char line[8192];
  FILE *fp = fopen("{os.path.join(tmp, 'x.csv')}", "r");
  while (fgets(line, sizeof line, fp)) {{
    char *p = line; for (int i = 0; i < {X.shape[1]}; i++) {{ x[i] = strtof(p, &p); if (*p == ',') p++; }}
    printf("%d\\n", {name}_predict(x, {X.shape[1]}));
  }}
  return 0;
}}
''')
    inc = emlearn.includedir
    exe = os.path.join(tmp, "a.out")
    subprocess.run(["gcc", "-O2", "-include", "stdlib.h", "-I", inc, src, "-o", exe, "-lm"], check=True)
    c_pred = np.array([int(v) for v in subprocess.run([exe], capture_output=True, text=True, check=True).stdout.split()])
    Xr = np.loadtxt(os.path.join(tmp, "x.csv"), delimiter=",").astype(np.float32)
    sk_pred = model.predict(Xr)
    hard = (np.mean([e.predict(Xr) for e in model.estimators_], axis=0) > 0.5).astype(int)
    agree = float(np.mean(c_pred == sk_pred))
    obj = os.path.join(tmp, "m.o")
    subprocess.run(["gcc", "-Os", "-c", "-x", "c", "-include", "stdlib.h", "-I", inc, header, "-o", obj], check=True)
    size = subprocess.run(["size", obj], capture_output=True, text=True).stdout
    info = dict(name=name, trees=len(model.estimators_), max_depth=model.max_depth, nodes=int(n_nodes),
                leaves=int(n_leaves), features=int(X.shape[1]), c_vs_sklearn_agreement=agree,
                c_vs_sklearn_majority_vote_agreement=float(np.mean(c_pred == hard)),
                header_bytes=os.path.getsize(header), host_object_size=size.strip().splitlines()[-1])
    with open(os.path.join(out, f"{name}_emlearn.json"), "w") as f:
        json.dump(info, f, indent=1)
    print(json.dumps(info, indent=1))


if __name__ == "__main__":
    main(*sys.argv[1:5])
