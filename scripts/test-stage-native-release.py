import importlib.util, json, hashlib, tempfile, unittest, zipfile
from subprocess import CompletedProcess
from pathlib import Path
from unittest.mock import patch
spec=importlib.util.spec_from_file_location("stage",Path(__file__).with_name("stage-native-release.py"))
stage=importlib.util.module_from_spec(spec);spec.loader.exec_module(stage)
def sha(x):return hashlib.sha256(x).hexdigest()
class StagingTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.root=Path(self.tmp.name);self.out=self.root/"out";self.out.mkdir()
        self.files={"RelayDesk-Setup.exe":b"MZsetup","RelayDesk-2.6.26-win-x64.msi":bytes.fromhex("d0cf11e0a1b11ae1")+b"msi","RelayDesk-Bootstrap.exe":b"MZbootstrap"}
        self.release={"version":"2.6.26","serverUrl":stage.CANONICAL,"runtime":"win-x64","installerFormat":"native-msi-setup-v1","signed":True,"signingProfile":"development","productionEligible":False,"publisherThumbprint":"a"*40,"sha256":sha(self.files["RelayDesk-Setup.exe"]),"msi":{"file":"RelayDesk-2.6.26-win-x64.msi","signed":True,"standaloneEnrollment":True},"bootstrap":{"file":"RelayDesk-Bootstrap.exe"}}
        for kind in ["msi","bootstrap"]:
            f=self.files[self.release[kind]["file"]];self.release[kind].update(size=len(f),sha256=sha(f))
    def tearDown(self): self.tmp.cleanup()
    def prepare(self):
        archive=self.root/"release.zip"
        with zipfile.ZipFile(archive,"w") as z:
            z.writestr("release.json",json.dumps(self.release))
            for name,data in self.files.items(): z.writestr(name,data)
        return stage.prepare(archive,self.out,"2.6.26","b"*40,"123","1")
    def test_verify_and_marker_last(self):
        c=self.prepare();self.assertEqual(c["version"],"2.6.26");self.assertFalse(c["productionEligible"])
        with patch.object(stage.subprocess,"run",side_effect=[CompletedProcess([],1,stderr="NoSuchKey")]+[CompletedProcess([],0)]*6) as run:
            stage.upload(self.out,c,"a"*32)
            keys=[call.args[0][call.args[0].index("--key")+1] for call in run.call_args_list if "put-object" in call.args[0]]
            self.assertEqual(keys[-2:],["candidates/123-1/candidate.json","latest.json"])
            self.assertTrue(all("native-installers" not in k for k in keys))
            self.assertTrue(all(stage.BUCKET in call.args[0] for call in run.call_args_list))
    def test_tamper(self):
        self.files["RelayDesk-Setup.exe"]=b"MZtampered"
        with self.assertRaisesRegex(ValueError,"SHA-256"):self.prepare()
    def test_bad_origin(self):
        self.release["serverUrl"]="https://untrusted.invalid"
        with self.assertRaisesRegex(ValueError,"origin"):self.prepare()
    def test_production_claim(self):
        self.release["productionEligible"]=True
        with self.assertRaisesRegex(ValueError,"controlled-test"):self.prepare()
    def test_partial_upload_no_pointer(self):
        c=self.prepare()
        with patch.object(stage.subprocess,"run",side_effect=[CompletedProcess([],1,stderr="NoSuchKey"),RuntimeError("failed")]) as run:
            with self.assertRaises(RuntimeError):stage.upload(self.out,c,"a"*32)
            self.assertEqual(run.call_count,2)
            self.assertFalse((self.out/"latest.json").exists())
    def test_newer_candidate_not_replaced(self):
        c=self.prepare()
        def old(*args,**kwargs):
            out=Path(args[0][args[0].index("latest.json")+1])
            out.write_text(json.dumps({"candidateId":"125-1","version":"2.6.27"}))
            return CompletedProcess([],0)
        with patch.object(stage.subprocess,"run",side_effect=old) as run:
            self.assertFalse(stage.upload(self.out,c,"a"*32))
            self.assertEqual(run.call_count,1)
if __name__=="__main__":unittest.main()
