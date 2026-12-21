import unittest
import networkx as nx
from main import graph, correlate


class Analysis(unittest.TestCase):
    def test_cascade(self):
        events = {d: 20 for d in nx.descendants(graph, "Router-07")}
        result = correlate(dict(events, **{"Router-07": 0}))
        group = result["groups"][0]
        self.assertEqual(
            (
                result["total"],
                len(result["down"]),
                group["root"],
                len(group["affected"]),
            ),
            (100, 35, "Router-07", 34),
        )

    def test_separate(self):
        self.assertEqual(
            len(correlate({"Router-07": 0, "SW-01": 61, "Router-03": 1})["groups"]), 3
        )
        self.assertEqual(correlate({})["groups"], [])
