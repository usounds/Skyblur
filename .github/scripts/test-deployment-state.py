import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest


SCRIPT = Path(__file__).with_name("deployment-state.sh").resolve()
MOCK_GH = r'''#!/usr/bin/env python3
import json
import os
import sys

args = sys.argv[1:]
endpoint = args[args.index("--method") + 2]
fields = dict(arg.split("=", 1) for arg in args if "=" in arg)
if args[args.index("--method") + 1] == "GET":
    if "/git/ref/heads/" in endpoint:
        print(os.environ.get("MOCK_BRANCH_TIP", os.environ["GITHUB_SHA"]))
    elif endpoint.endswith("/deployments"):
        key = fields["environment"] + "/" + fields["task"]
        for deployment in json.loads(os.environ["MOCK_DEPLOYMENTS"]).get(key, []):
            print(f"{deployment[0]}\t{deployment[1]}")
    else:
        deployment_id = endpoint.split("/")[-2]
        for state in json.loads(os.environ["MOCK_STATUSES"]).get(deployment_id, []):
            print(state)
elif endpoint.endswith("/deployments"):
    body = json.load(sys.stdin)
    assert body["auto_merge"] is False and body["required_contexts"] == []
    assert body["ref"] == os.environ["GITHUB_SHA"]
    assert body["task"] == "deploy:backend" and body["environment"] == "preview"
    print("123")
else:
    assert endpoint.endswith("/123/statuses")
    assert fields["auto_inactive"] == "false"
    assert fields["state"] in ("in_progress", "success", "failure")
    print(fields["state"])
'''


class DeploymentStateTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.repo = self.root / "repo"
        self.repo.mkdir()
        self.env = dict(os.environ, GITHUB_REPOSITORY="example/skyblur",
                        GITHUB_EVENT_NAME="push", GITHUB_REF_NAME="preview", GITHUB_SERVER_URL="https://github.com",
                        GITHUB_RUN_ID="42", GIT_CONFIG_GLOBAL=os.devnull,
                        GIT_CONFIG_NOSYSTEM="1", MOCK_DEPLOYMENTS="{}", MOCK_STATUSES="{}")
        self.env.pop("GH_TOKEN", None)
        self.env["PATH"] = str(self.root) + os.pathsep + self.env["PATH"]
        gh = self.root / "gh"
        gh.write_text(MOCK_GH)
        gh.chmod(0o755)
        self.git("init", "-q")
        self.git("config", "user.name", "CI test")
        self.git("config", "user.email", "ci@example.invalid")
        self.base = self.commit({"packages/frontend/package.json": "v1", "packages/backend/package.json": "v1"})

    def git(self, *args):
        return self.run_command("git", *args)

    def run_command(self, *args):
        result = subprocess.run(args, cwd=self.repo, env=self.env, check=True,
                                text=True, capture_output=True)
        return result.stdout.strip()

    def commit(self, changes):
        for filename, content in changes.items():
            path = self.repo / filename
            path.parent.mkdir(parents=True, exist_ok=True)
            if content is None:
                path.unlink()
            else:
                path.write_text(content)
        self.git("add", "-A")
        self.git("commit", "-qm", "test change")
        self.env["GITHUB_SHA"] = self.git("rev-parse", "HEAD")
        return self.env["GITHUB_SHA"]

    def history(self, deployments, statuses):
        self.env["MOCK_DEPLOYMENTS"] = json.dumps(deployments)
        self.env["MOCK_STATUSES"] = json.dumps(statuses)

    def changed(self, package, stage="preview"):
        return self.run_command("bash", str(SCRIPT), "changed", package, stage)

    def test_first_run_and_environment_isolation(self):
        self.assertEqual(self.changed("frontend"), "true")
        self.history({"preview/deploy:frontend": [[1, self.base]]}, {"1": ["success"]})
        self.assertEqual(self.changed("frontend"), "false")
        self.assertEqual(self.changed("frontend", "production"), "true")
        self.assertEqual(self.changed("backend"), "true")

    def test_backend_is_pending_after_frontend_only_fix(self):
        first_push = self.commit({"packages/frontend/package.json": "v2", "packages/backend/package.json": "v2"})
        self.commit({"packages/frontend/package.json": "v3"})
        self.history({"preview/deploy:frontend": [[1, first_push]],
                      "preview/deploy:backend": [[2, self.base]]},
                     {"1": ["success"], "2": ["inactive", "success"]})
        self.assertEqual(self.changed("frontend"), "true")
        self.assertEqual(self.changed("backend"), "true")
        self.history({"preview/deploy:backend": [[3, first_push]]}, {"3": ["success"]})
        self.assertEqual(self.changed("backend"), "false")

    def test_failed_attempt_is_retried_even_if_changes_were_reverted(self):
        failed = self.commit({"packages/backend/package.json": "v2"})
        self.commit({"packages/backend/package.json": "v1"})
        self.history({"preview/deploy:backend": [[2, failed], [1, self.base]]},
                     {"2": ["failure", "in_progress"], "1": ["inactive", "success"]})
        self.assertEqual(self.changed("backend"), "true")
        self.assertEqual(self.changed("frontend"), "true")

    def test_deleted_package_file_and_shared_changes(self):
        self.history({"preview/deploy:frontend": [[1, self.base]],
                      "preview/deploy:backend": [[2, self.base]]},
                     {"1": ["success"], "2": ["success"]})
        self.commit({"packages/frontend/package.json": None})
        self.assertEqual(self.changed("frontend"), "true")
        self.assertEqual(self.changed("backend"), "false")
        self.commit({"packages/shared/logic/example.ts": "changed"})
        self.assertEqual(self.changed("backend"), "true")

    def test_root_lockfile_and_lexicon_changes_trigger_both_packages(self):
        self.history({"preview/deploy:frontend": [[1, self.base]],
                      "preview/deploy:backend": [[2, self.base]]},
                     {"1": ["success"], "2": ["success"]})
        with_lock = self.commit({"pnpm-lock.yaml": "new dependency resolution"})
        self.assertEqual(self.changed("frontend"), "true")
        self.assertEqual(self.changed("backend"), "true")
        self.history({"preview/deploy:frontend": [[3, with_lock]],
                      "preview/deploy:backend": [[4, with_lock]]},
                     {"3": ["success"], "4": ["success"]})
        self.commit({"lexicon/uk/skyblur/post/example.json": "{}"})
        self.assertEqual(self.changed("frontend"), "true")
        self.assertEqual(self.changed("backend"), "true")

    def test_stale_rerun_and_manual_dispatch(self):
        newer = self.commit({"packages/backend/package.json": "v2"})
        self.history({"preview/deploy:backend": [[1, newer]]}, {"1": ["success"]})
        self.env["GITHUB_EVENT_NAME"] = "workflow_dispatch"
        self.assertEqual(self.changed("backend"), "true")
        self.env["GITHUB_SHA"] = self.base
        self.env["MOCK_BRANCH_TIP"] = newer
        self.assertEqual(self.changed("backend"), "false")

    def test_rollback_to_previous_branch_tip_is_deployable(self):
        newer = self.commit({"packages/backend/package.json": "v2"})
        self.history({"preview/deploy:backend": [[1, newer]]}, {"1": ["success"]})
        self.env["GITHUB_SHA"] = self.base
        self.assertEqual(self.changed("backend"), "true")

    def test_superseded_revision_is_skipped_even_without_a_deployment(self):
        old_revision = self.commit({"packages/frontend/package.json": "v2"})
        self.env["MOCK_BRANCH_TIP"] = self.commit({"packages/frontend/package.json": "v1"})
        self.env["GITHUB_SHA"] = old_revision
        self.assertEqual(self.changed("frontend"), "false")

    def test_begin_and_finish(self):
        deployment_id = self.run_command("bash", str(SCRIPT), "begin", "backend", "preview")
        self.assertEqual(deployment_id, "123")
        for state in ("failure", "success"):
            self.assertEqual(self.run_command("bash", str(SCRIPT), "finish", "backend",
                                              "preview", deployment_id, state), state)


if __name__ == "__main__":
    unittest.main()
