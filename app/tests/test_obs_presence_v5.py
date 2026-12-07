"""Tests de presencia OBS en tiempo real, pines persistentes y API/WS (v5)."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from aiohttp.test_utils import AioHTTPTestCase

from server.app import create_app
from server.config import LOCAL_AUTH_TOKEN
from server.services import presence_service


class _FakeWs:
    pass


class TestPresenceServiceUnit(unittest.TestCase):
    def setUp(self):
        self._td = tempfile.TemporaryDirectory()
        self._state_file = Path(self._td.name) / "obs_presence_state.json"
        self._patch = patch.object(presence_service, "PRESENCE_STATE_FILE", self._state_file)
        self._patch.start()
        presence_service.reset_live_state(clear_persisted=True)

    def tearDown(self):
        presence_service.reset_live_state(clear_persisted=True)
        self._patch.stop()
        self._td.cleanup()

    def test_ignores_preview_and_prioritizes_active_obs(self):
        ws_prev = _FakeWs()
        ws_browser = _FakeWs()
        ws_obs1 = _FakeWs()
        ws_obs2 = _FakeWs()

        changed, _ = presence_service.register_presence(ws_prev, {
            "sceneKey": "oss_podcast",
            "source": "preview",
            "active": True,
        })
        self.assertFalse(changed)

        presence_service.register_presence(ws_browser, {
            "sceneKey": "chill",
            "source": "browser",
            "active": True,
        })
        presence_service.register_presence(ws_obs1, {
            "sceneKey": "oss_podcast",
            "source": "obs",
            "active": False,
            "visible": False,
        })
        presence_service.register_presence(ws_obs2, {
            "sceneKey": "cozy_pomodoro",
            "source": "obs",
            "active": True,
            "visible": True,
            "controlLevel": 3,
            "obsScenes": ["Preparando", "Charla", "Gameplay", "Charla"],
        })

        snap = presence_service.get_presence_snapshot()
        self.assertEqual(snap["activeSceneKey"], "cozy_pomodoro")
        self.assertEqual([c["sceneKey"] for c in snap["connected"]], ["cozy_pomodoro", "oss_podcast", "chill"])
        self.assertEqual(snap["connected"][0]["controlLevel"], 3)
        self.assertEqual(snap["obsScenes"], ["Preparando", "Charla", "Gameplay"])
        self.assertEqual(snap["recentObs"][0], "cozy_pomodoro")
        self.assertIn("oss_podcast", snap["recentObs"])
        self.assertNotIn("chill", snap["recentObs"])

        removed, after = presence_service.unregister_presence(ws_obs2)
        self.assertTrue(removed)
        self.assertEqual(after["activeSceneKey"], "chill")

    def test_pin_persistence_and_clear_recent(self):
        ws_obs = _FakeWs()
        presence_service.register_presence(ws_obs, {"sceneKey": "gamer_speedrun", "source": "obs", "active": True})
        snap = presence_service.set_pin("gamer_speedrun", True)
        self.assertIn("gamer_speedrun", snap["pinned"])

        presence_service.reset_live_state(clear_persisted=False)
        reloaded = presence_service.reload_persisted_state()
        self.assertIn("gamer_speedrun", reloaded["pinned"])
        self.assertIn("gamer_speedrun", reloaded["recentObs"])

        snap = presence_service.clear_recent()
        self.assertEqual(snap["recentObs"], [])
        snap = presence_service.set_pin("gamer_speedrun")
        self.assertEqual(snap["pinned"], [])


class TestPresenceApiAndWs(AioHTTPTestCase):
    async def get_application(self):
        return create_app()

    async def setUpAsync(self):
        await super().setUpAsync()
        self._td = tempfile.TemporaryDirectory()
        self._state_file = Path(self._td.name) / "obs_presence_state.json"
        self._patch = patch.object(presence_service, "PRESENCE_STATE_FILE", self._state_file)
        self._patch.start()
        presence_service.reset_live_state(clear_persisted=True)

    async def tearDownAsync(self):
        presence_service.reset_live_state(clear_persisted=True)
        self._patch.stop()
        self._td.cleanup()
        await super().tearDownAsync()

    async def test_ws_presence_broadcast_and_http_pin_endpoints(self):
        headers = {"Origin": "http://127.0.0.1:8080"}
        async with self.client.ws_connect("/ws", headers=headers) as ws_panel, \
                   self.client.ws_connect("/ws", headers=headers) as ws_obs:
            # Consumir system_status y presencia inicial del panel y de ws_obs
            m1 = await ws_panel.receive_json()
            m2 = await ws_panel.receive_json()
            self.assertEqual(m1["type"], "system_status")
            self.assertEqual(m2["type"], "obs_presence_update")
            await ws_obs.receive_json()
            await ws_obs.receive_json()

            await ws_obs.send_str(json.dumps({
                "type": "client_presence",
                "sceneKey": "oss_podcast",
                "path": "/streamthemes/Open_stream_Pack/overlays/podcast_talk/index.html",
                "source": "obs",
                "active": True,
                "visible": True,
            }))

            upd = await ws_panel.receive_json()
            obs_upd = await ws_obs.receive_json()
            self.assertEqual(upd["type"], "obs_presence_update")
            self.assertEqual(obs_upd["type"], "obs_presence_update")
            self.assertEqual(upd["presence"]["activeSceneKey"], "oss_podcast")

            resp = await self.client.get("/api/obs/presence")
            self.assertEqual(resp.status, 200)
            body = await resp.json()
            self.assertEqual(body["presence"]["activeSceneKey"], "oss_podcast")
            self.assertEqual(body["totalWsClients"], 2)

            ping_resp = await self.client.post(
                "/api/obs/presence/ping",
                json={},
                headers={"X-Local-Token": LOCAL_AUTH_TOKEN},
            )
            self.assertEqual(ping_resp.status, 200)
            ping_body = await ping_resp.json()
            self.assertEqual(ping_body["totalWsClients"], 2)
            req_msg = await ws_obs.receive_json()
            self.assertEqual(req_msg["type"], "request_presence")

            pin_resp = await self.client.post(
                "/api/obs/presence/pin",
                json={"sceneKey": "cozy_art", "pinned": True},
                headers={"X-Local-Token": LOCAL_AUTH_TOKEN},
            )
            self.assertEqual(pin_resp.status, 200)
            pin_body = await pin_resp.json()
            self.assertIn("cozy_art", pin_body["presence"]["pinned"])


if __name__ == "__main__":
    unittest.main()
