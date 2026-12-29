#!/usr/bin/env python3
"""Hold mode of the P1 stand-in agent.

Loads the sibling file p1-standin.py from this folder and replaces its Agent.prompt by a function that first waits while the
file named by the environment variable P1_HOLD_FILE exists (checked every 0.2 s, at most P1_HOLD_MAX seconds, default 120),
then calls the original Agent.prompt. Then it runs the stand-in's main(). Nothing else is changed; p1-standin.py is not edited.
"""
import importlib.util
import os
import time

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("p1_standin", os.path.join(HERE, "p1-standin.py"))
standin = importlib.util.module_from_spec(spec)
spec.loader.exec_module(standin)

_original_prompt = standin.Agent.prompt


def _held_prompt(self, text):
    hold_file = os.environ.get("P1_HOLD_FILE", "")
    limit = float(os.environ.get("P1_HOLD_MAX", "120"))
    deadline = time.time() + limit
    while hold_file and os.path.exists(hold_file) and time.time() < deadline:
        time.sleep(0.2)
    return _original_prompt(self, text)


standin.Agent.prompt = _held_prompt

if __name__ == "__main__":
    standin.main()
