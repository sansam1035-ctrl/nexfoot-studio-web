import unittest
from latency_wav import edges,pairs,stats
class TestLatency(unittest.TestCase):
 def test_edges(self):self.assertEqual(edges([0,150,160,0,0,180,0],100,3),[1,5])
 def test_pair(self):self.assertEqual(pairs([100,300,500],[120,320,340,490,550],100),[(100,120),(500,550)])
 def test_stats(self):self.assertEqual(stats([1,2,3,4])["p95_ms"],4)
if __name__=="__main__":unittest.main()
