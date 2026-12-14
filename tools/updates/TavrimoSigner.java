import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;
import com.android.apksig.apk.ApkUtils;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.file.*;
import java.security.*;
import java.security.cert.X509Certificate;
import java.util.*;
import java.util.zip.ZipFile;

public final class TavrimoSigner {
    private static final String APP="app.tavrimo.mobile";
    private static final String ALIAS="tavrimo";
    private static final Path HOME=Path.of(System.getProperty("user.home"),".tavrimo-signing");
    private static final Path KEY=HOME.resolve("tavrimo.p12");
    private static final Path RECEIPT=HOME.resolve("mobile.properties");
    private static final Path INPUT=Path.of("Tavrimo.bin");

    private static void require(boolean valid,String message) throws IOException {
        if(!valid) throw new IOException(message);
    }

    private static String hash(byte[] bytes) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    }

    private static int checkInput() throws Exception {
        String digest=Files.readString(Path.of("Tavrimo.sha256")).trim();
        require(hash(Files.readAllBytes(INPUT)).equalsIgnoreCase(digest),"Файл приложения повреждён. Скачайте комплект заново.");
        try(ZipFile zip=new ZipFile(INPUT.toFile())){
            byte[] xml=zip.getInputStream(zip.getEntry("AndroidManifest.xml")).readAllBytes();
            require(APP.equals(ApkUtils.getPackageNameFromBinaryAndroidManifest(ByteBuffer.wrap(xml))),"Неверный пакет Android.");
            return ApkUtils.getVersionCodeFromBinaryAndroidManifest(ByteBuffer.wrap(xml));
        }
    }

    private static void createKey(char[] pass) throws Exception {
        Path tmp=Files.createTempDirectory(HOME,"new-");
        Path candidate=tmp.resolve("key.p12");
        try{
            String exe=File.separatorChar=='\\'?"keytool.exe":"keytool";
            var builder=new ProcessBuilder(Path.of(System.getProperty("java.home"),"bin",exe).toString(),
                "-genkeypair","-keystore",candidate.toString(),"-alias",ALIAS,"-storetype","PKCS12",
                "-storepass:env","LOCAL_STORE_PASSWORD","-keyalg","RSA","-keysize","3072",
                "-dname","CN=Tavrimo Mobile","-validity","10000");
            builder.environment().put("LOCAL_STORE_PASSWORD",new String(pass));
            require(builder.inheritIO().start().waitFor()==0,"Не удалось создать ключ.");
            Files.move(candidate,KEY);
        }finally{
            Files.deleteIfExists(candidate);
            Files.deleteIfExists(tmp);
        }
    }

    private static char[] password(boolean fresh) throws Exception {
        Console c=System.console();
        require(c!=null,"Откройте Start.cmd из распакованной папки.");
        if(fresh){
            c.printf("Первый запуск. Если у вас уже есть ключ, закройте окно и восстановите его. %n");
            c.printf("Для нового ключа введите NEW и нажмите Enter.%n");
            require("NEW".equals(c.readLine()),"Создание отменено.");
        }
        char[] pass=c.readPassword(fresh?"Новый пароль (от 12 символов, латиница и цифры): ":"Пароль ключа: ");
        require(pass!=null && pass.length>0,"Пароль не введён.");
        if(fresh){
            require(pass.length>=12,"Слишком короткий пароль.");
            for(char ch:pass)require(ch>=33 && ch<=126,"Используйте латиницу, цифры и знаки без пробелов.");
            char[] repeat=c.readPassword("Повторите пароль: ");
            boolean same=Arrays.equals(pass,repeat);
            if(repeat!=null)Arrays.fill(repeat,'\0');
            require(same,"Пароли не совпадают.");
        }
        return pass;
    }

    static void run(char[] testPass) throws Exception {
        int version=checkInput();
        require(version>=150200,"Неподдерживаемая версия.");
        Files.createDirectories(HOME);
        boolean fresh=Files.notExists(KEY);
        Properties last=new Properties();
        if(Files.exists(RECEIPT)){
            require(!fresh,"Ключ не найден. Восстановите резервную копию tavrimo.p12.");
            try(var in=Files.newInputStream(RECEIPT)){last.load(in);}
            require(last.containsKey("sha256") && version>=Integer.parseInt(last.getProperty("version")),
                "Нельзя установить более старую версию.");
        }
        System.out.println("Tavrimo Mobile  "+version/10000+"."+version/100%100+"."+version%100);
        System.out.println("Ключ: "+KEY);
        char[] pass=testPass==null?password(fresh):testPass.clone();
        KeyStore store=KeyStore.getInstance("PKCS12");
        PrivateKey key;
        try{
            if(fresh)createKey(pass);
            try(var stream=Files.newInputStream(KEY)){store.load(stream,pass);}
            catch(IOException e){throw new IOException("Проверьте пароль и файл ключа. Ключ не изменён.");}
            key=(PrivateKey)store.getKey(ALIAS,pass);
        }finally{Arrays.fill(pass,'\0');}
        require(key!=null,"В хранилище нет ключа tavrimo.");
        var cert=(X509Certificate)store.getCertificate(ALIAS);
        String fingerprint=hash(cert.getEncoded());
        require(fingerprint.equals(last.getProperty("sha256",fingerprint)),"Сертификат изменился. Верните исходный ключ.");
        var signer=new ApkSigner.SignerConfig.Builder(ALIAS,key,List.of(cert)).build();
        Path tmp=Files.createTempFile(Path.of("."),"signed-",".apk");
        Path receipt=Files.createTempFile(HOME,"receipt-",".tmp");
        try{
            new ApkSigner.Builder(List.of(signer)).setInputApk(INPUT.toFile()).setOutputApk(tmp.toFile())
                .setV1SigningEnabled(false).setV2SigningEnabled(true).setV3SigningEnabled(true)
                .setV4SigningEnabled(false).setDebuggableApkPermitted(false).build().sign();
            var check=new ApkVerifier.Builder(tmp.toFile()).build().verify();
            require(check.isVerified() && check.isVerifiedUsingV2Scheme() && check.isVerifiedUsingV3Scheme()
                && check.getSignerCertificates().equals(List.of(cert)),"Подпись APK не прошла проверку.");
            last.setProperty("sha256",fingerprint);
            last.setProperty("version",String.valueOf(version));
            try(var out=Files.newOutputStream(receipt)){last.store(out,"Tavrimo Mobile");}
            Files.move(receipt,RECEIPT,StandardCopyOption.REPLACE_EXISTING);
            Files.move(tmp,Path.of("Tavrimo-Mobile.apk"),StandardCopyOption.REPLACE_EXISTING);
            System.out.println("SHA-256 сертификата: "+fingerprint);
            System.out.println("Готово. Перенесите Tavrimo-Mobile.apk на телефон.");
            System.out.println("Сохраните копию tavrimo.p12 и пароль отдельно. Не отправляйте их другим.");
        }finally{
            Files.deleteIfExists(tmp);
            Files.deleteIfExists(receipt);
        }
    }

    public static void main(String[] args){
        try{run(null);}
        catch(Exception e){System.err.println("Ошибка: "+e.getMessage());System.exit(1);}
    }
}
