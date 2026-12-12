import Toybox.Lang;
import Toybox.WatchUi;

class OptiBug {
    var labelUnitString as String;
    var labels as [String, String, String];

    function initialize(measureId as Number) {
        self.labelUnitString = "foo";
        self.labels = [getLabel1(), getLabel2(), getLabel3()];
    }

    (:inline)
    hidden function getLabel1() as String {
        // @match "Should have been removed"
        var labelSuffix = self.labelUnitString;
        return (
            (WatchUi.loadResource(Rez.Strings.AppName) as String) + labelSuffix
        );
    }
    // @expect "getLabel2 was not removed from the program because its symbol was referenced"
    (:inline)
    hidden function getLabel2() as String {
        var labelSuffix = self.labelUnitString;
        return (
            (WatchUi.loadResource(Rez.Strings.AppName) as String) + labelSuffix
        );
    }
    // @expect "getLabel3 was not removed from the program because it is called directly"
    (:inline)
    function getLabel3() as String {
        var labelSuffix = self.labelUnitString;
        return (
            (WatchUi.loadResource(Rez.Strings.AppName) as String) + labelSuffix
        );
    }
}

class Unrelated {
    var label as String;
    var symbol as Symbol = :getLabel2;
    function initialize() {
        // @match "= getLabel1"
        label = getLabel1();
    }
    (:keep)
    function getLabel1() as String {
        var ob = new OptiBug(1);
        ob.getLabel3();
        var v = "";
        for (var i = 0; i < 5; i++) {
            v += "x";
        }
        return v;
    }
}
