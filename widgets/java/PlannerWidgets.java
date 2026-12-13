package app.tavrimo.planner;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name="PlannerWidgets")
public class PlannerWidgets extends Plugin {
    private static SharedPreferences cache(Context context) {
        return context.getSharedPreferences("widget_preview", Context.MODE_PRIVATE);
    }
    private static int[] ids(Context c, Class<?> provider) {
        return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c,provider));
    }
    private static boolean installed(Context c) {
        return ids(c,Classes.class).length + ids(c,Day.class).length > 0;
    }
    @PluginMethod
    public void publish(PluginCall call) {
        Context c = getContext();
        if (installed(c)) {
            cache(c).edit().putString("items",call.getString("items","[]"))
                .putLong("saved",System.currentTimeMillis()).apply();
            draw(c,true,ids(c,Classes.class));
            draw(c,false,ids(c,Day.class));
        } else cache(c).edit().clear().apply();
        call.resolve();
    }
    public static class Day extends AppWidgetProvider {
        @Override public void onUpdate(Context c,AppWidgetManager manager,int[] ids) {
            draw(c,this instanceof Classes,ids);
        }
        @Override public void onDisabled(Context c) {
            if (!installed(c)) cache(c).edit().clear().apply();
        }
    }
    public static final class Classes extends Day {}

    private static String date(long at,String format) {
        return new SimpleDateFormat(format,new Locale("ru","RU")).format(new Date(at));
    }
    private static void draw(Context c,boolean classes,int[] widgets) {
        long now=System.currentTimeMillis();
        long saved=cache(c).getLong("saved",0);
        RemoteViews view=new RemoteViews(c.getPackageName(),R.layout.tavrimo_widget);
        view.setTextViewText(R.id.widget_header,classes?"ПАРЫ":"ПЛАН ДНЯ");
        view.setTextViewText(R.id.widget_stamp,saved==0?"Tavrimo":"Обновлено "+date(saved,"dd.MM HH:mm"));
        int[] lines={R.id.widget_a,R.id.widget_b,R.id.widget_c};
        int count=0;
        try {
            JSONArray items=new JSONArray(cache(c).getString("items","[]"));
            for(int i=0;i<items.length() && count<lines.length;i++){
                JSONObject item=items.getJSONObject(i);
                long start=item.getLong("start");
                if(item.getLong("end")<=now || (classes&&!item.optBoolean("lesson"))) continue;
                boolean today=date(start,"yyyyMMdd").equals(date(now,"yyyyMMdd"));
                if(!today&&!classes) continue;
                String prefix=item.optBoolean("allDay")?"Весь день":date(start,today?"HH:mm":"dd.MM HH:mm");
                String room=item.optString("room");
                view.setTextViewText(lines[count++],prefix+"   "+item.getString("title")+(room.isEmpty()?"":" · "+room));
            }
        } catch(Exception ignored) { count=0; }
        if(count==0) view.setTextViewText(lines[count++],saved==0 || now-saved>86400000L
            ?"Открой Tavrimo для обновления":classes?"Нет сохранённых пар":"Больше нет событий на сегодня");
        while(count<lines.length) view.setTextViewText(lines[count++],"");
        Intent open=new Intent(c,MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_SINGLE_TOP);
        view.setOnClickPendingIntent(R.id.widget_body,PendingIntent.getActivity(c,0,open,
            PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE));
        AppWidgetManager.getInstance(c).updateAppWidget(widgets,view);
    }
}
